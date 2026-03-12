import React, { useState, useRef, useCallback, useEffect } from 'react';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

/**
 * buildQuestions(parsed, rawText)
 *
 * Intelligently generates ONLY the relevant questions based on what was
 * detected in the voice input. No unnecessary questions are shown.
 *
 * Rules
 * ─────
 * • Rating     → always ask (core quality signal)
 * • Quantity reason → only if a quantity was detected
 * • Labour count → only if the material is construction-related
 * • Completion time → only if a project ID or location was mentioned
 * • Supervisor → only if labour is likely involved (construction materials)
 * • Safety concerns → only if condition is poor/damaged
 * • Additional remarks → always ask as a final catch-all
 */

const CONSTRUCTION_MATERIALS = [
    'cement', 'brick', 'concrete', 'steel', 'rebar', 'gravel', 'sand',
    'stone', 'timber', 'plywood', 'pipe', 'wire', 'glass', 'wood',
];

function isConstructionMaterial(material) {
    if (!material) return false;
    return CONSTRUCTION_MATERIALS.some(m => material.toLowerCase().includes(m));
}

function buildQuestions(parsed, rawText) {
    const questions = [];
    const text = (rawText || '').toLowerCase();
    const isConstruction = isConstructionMaterial(parsed?.material);
    const hasQuantity = parsed?.quantity > 0;
    const hasProject = !!parsed?.projectId;
    const hasLocation = !!parsed?.location;
    const isPoorCondition = ['poor', 'damaged', 'worn', 'bad'].includes(parsed?.condition?.toLowerCase());

    // ── 1. Quality rating — always ──────────────────────────────────────────
    questions.push({
        key: 'rating',
        icon: '⭐',
        text: 'What would you rate the overall quality of this work?',
        hint: 'Tap a star from 1 to 5',
        type: 'rating',
    });

    // ── 2. Quantity reason — only when quantity detected ────────────────────
    if (hasQuantity) {
        const mat = parsed.material || 'material';
        const qty = parsed.quantity;
        questions.push({
            key: 'quantityReason',
            icon: '🧱',
            text: `Why are ${qty} units of ${mat} needed here?`,
            hint: 'e.g. "Foundation work for the entire Block A"',
            type: 'text',
        });
    }

    // ── 3. Labour count — only for construction materials ───────────────────
    if (isConstruction) {
        questions.push({
            key: 'labourCount',
            icon: '👷',
            text: 'How many labourers are currently working on this task?',
            hint: 'e.g. "12" or "around 8 workers"',
            type: 'text',
        });
    }

    // ── 4. Supervisor name — only for construction with project/location ────
    if (isConstruction && (hasProject || hasLocation)) {
        questions.push({
            key: 'supervisorName',
            icon: '🧑‍💼',
            text: 'Who is the site supervisor for this task?',
            hint: 'e.g. "Ramesh Kumar" or "N/A"',
            type: 'text',
        });
    }

    // ── 5. Completion time — only when project or location is known ─────────
    if (hasProject || hasLocation) {
        questions.push({
            key: 'completionTime',
            icon: '⏱️',
            text: 'What is the estimated time to complete this work?',
            hint: 'e.g. "3 days", "2 weeks", "by end of month"',
            type: 'text',
        });
    }

    // ── 6. Safety concern — only when condition is poor/damaged ─────────────
    if (isPoorCondition) {
        questions.push({
            key: 'safetyConcern',
            icon: '⚠️',
            text: `The condition was reported as "${parsed.condition}". What is the safety risk?`,
            hint: 'Describe the risk or corrective action needed',
            type: 'text',
        });
    }

    // ── 7. Equipment used — only for construction ───────────────────────────
    if (isConstruction && text.includes('block') || text.includes('floor') || text.includes('foundation') || hasProject) {
        questions.push({
            key: 'equipmentUsed',
            icon: '🏗️',
            text: 'What equipment or machinery is being used?',
            hint: 'e.g. "Concrete mixer, crane" or "None"',
            type: 'text',
        });
    }

    // ── 8. Remarks — always last ────────────────────────────────────────────
    questions.push({
        key: 'remarks',
        icon: '📝',
        text: 'Any additional remarks or observations?',
        hint: 'Optional — say "none" to skip',
        type: 'text',
    });

    return questions;
}

// ── Star Rating Input ─────────────────────────────────────────────────────────
function StarRating({ value, onChange }) {
    const [hovered, setHovered] = useState(0);
    return (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', margin: '12px 0' }}>
            {[1, 2, 3, 4, 5].map(n => (
                <button
                    key={n}
                    type="button"
                    onMouseEnter={() => setHovered(n)}
                    onMouseLeave={() => setHovered(0)}
                    onClick={() => onChange(n)}
                    style={{
                        background: 'none', border: 'none', cursor: 'pointer',
                        fontSize: '2rem', lineHeight: 1,
                        filter: (hovered || value) >= n ? 'none' : 'grayscale(1) opacity(0.3)',
                        transform: (hovered || value) >= n ? 'scale(1.25)' : 'scale(1)',
                        transition: 'all 0.15s ease',
                    }}
                >⭐</button>
            ))}
        </div>
    );
}

// ── Individual Question Slide ─────────────────────────────────────────────────
function QuestionSlide({ q, stepIdx, totalSteps, onAnswer }) {
    const [inputVal, setInputVal] = useState('');
    const [ratingVal, setRatingVal] = useState(0);
    const [listening, setListening] = useState(false);
    const [interim, setInterim] = useState('');
    const recRef = useRef(null);
    const inputRef = useRef(null);

    useEffect(() => {
        if (q.type !== 'rating') inputRef.current?.focus();
    }, [q]);

    const startVoice = useCallback(() => {
        if (!SR) return alert('Speech Recognition not supported in this browser.');
        if (listening) { recRef.current?.stop(); return; }

        const rec = new SR();
        recRef.current = rec;
        rec.lang = 'en-IN';
        rec.continuous = false;
        rec.interimResults = true;
        rec.maxAlternatives = 1;

        rec.onstart = () => setListening(true);
        rec.onerror = () => { setListening(false); setInterim(''); };
        rec.onend = () => { setListening(false); setInterim(''); };
        rec.onresult = e => {
            let fin = '', tmp = '';
            for (const r of e.results) {
                if (r.isFinal) fin += r[0].transcript;
                else tmp += r[0].transcript;
            }
            if (fin) setInputVal(v => (v + ' ' + fin).trim());
            setInterim(tmp);
        };
        rec.start();
    }, [listening]);

    const handleSubmit = () => {
        const answer = q.type === 'rating' ? ratingVal : (inputVal.trim() || 'N/A');
        if (q.type === 'rating' && !ratingVal) return;
        onAnswer(q.key, answer);
    };

    const canSubmit = q.type === 'rating' ? ratingVal > 0 : true;
    const displayVal = inputVal + (interim ? ' ' + interim : '');

    return (
        <div className="wiz-slide">
            {/* Progress */}
            <div className="wiz-progress-wrap">
                <div className="wiz-progress-bar" style={{ width: `${((stepIdx + 1) / totalSteps) * 100}%` }} />
            </div>
            <div className="wiz-step-count">{stepIdx + 1} / {totalSteps}</div>

            {/* Question */}
            <div className="wiz-question-icon">{q.icon}</div>
            <div className="wiz-question-text">{q.text}</div>
            <div className="wiz-question-hint">{q.hint}</div>

            {/* Input */}
            {q.type === 'rating' ? (
                <StarRating value={ratingVal} onChange={setRatingVal} />
            ) : (
                <div className="wiz-input-row">
                    <input
                        ref={inputRef}
                        className="wiz-input"
                        value={displayVal}
                        onChange={e => setInputVal(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && canSubmit) handleSubmit(); }}
                        placeholder="Type or press mic to speak…"
                    />
                    <button
                        className={`wiz-mic-btn${listening ? ' active' : ''}`}
                        onClick={startVoice}
                        title={listening ? 'Stop' : 'Speak answer'}
                        type="button"
                    >
                        {listening ? '⏹' : '🎤'}
                    </button>
                </div>
            )}

            <button
                className="btn btn-success wiz-confirm-btn"
                onClick={handleSubmit}
                disabled={!canSubmit}
            >
                {stepIdx === totalSteps - 1 ? '✅ Finish' : 'Next →'}
            </button>
        </div>
    );
}

// ── Done Slide ────────────────────────────────────────────────────────────────
const LABELS = {
    rating: ['⭐', 'Quality Rating'],
    quantityReason: ['🧱', 'Quantity Reason'],
    labourCount: ['👷', 'Labour Count'],
    supervisorName: ['🧑‍💼', 'Supervisor'],
    completionTime: ['⏱️', 'Completion Time'],
    safetyConcern: ['⚠️', 'Safety Concern'],
    equipmentUsed: ['🏗️', 'Equipment Used'],
    remarks: ['📝', 'Remarks'],
};

function DoneSlide({ answers }) {
    return (
        <div className="wiz-done-slide">
            <div style={{ fontSize: '2.5rem', marginBottom: 8 }}>🎉</div>
            <div className="wiz-done-title">All done!</div>
            <div className="wiz-done-subtitle">Review your answers, then click Save Record.</div>
            <div className="wiz-summary-list">
                {Object.entries(answers).map(([k, v]) => {
                    const [icon, label] = LABELS[k] || ['•', k];
                    return (
                        <div key={k} className="wiz-summary-row">
                            <span className="wiz-summary-icon">{icon}</span>
                            <span className="wiz-summary-label">{label}</span>
                            <span className="wiz-summary-value">
                                {k === 'rating' ? '⭐'.repeat(Number(v)) : String(v)}
                            </span>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

// ── Main Export ───────────────────────────────────────────────────────────────
export default function QuestionWizard({ parsed, rawText, onDone }) {
    const questions = buildQuestions(parsed, rawText);
    const [step, setStep] = useState(0);
    const [answers, setAnswers] = useState({});
    const [done, setDone] = useState(false);

    const handleAnswer = (key, value) => {
        const updated = { ...answers, [key]: value };
        setAnswers(updated);
        if (step < questions.length - 1) {
            setStep(s => s + 1);
        } else {
            setDone(true);
            onDone(updated);
        }
    };

    return (
        <div className="wiz-container">
            <div className="wiz-header">
                <span className="wiz-header-icon">💬</span>
                <span className="wiz-header-title">
                    Follow-Up Questions
                    <span style={{ fontWeight: 400, opacity: 0.6, marginLeft: 8, textTransform: 'none', letterSpacing: 0 }}>
                        ({questions.length} relevant to your input)
                    </span>
                </span>
            </div>
            <div className="wiz-body">
                {done ? (
                    <DoneSlide answers={answers} />
                ) : (
                    <QuestionSlide
                        key={step}
                        q={questions[step]}
                        stepIdx={step}
                        totalSteps={questions.length}
                        onAnswer={handleAnswer}
                    />
                )}
            </div>
        </div>
    );
}
