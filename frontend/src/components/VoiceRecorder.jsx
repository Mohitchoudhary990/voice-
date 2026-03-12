import React, { useState, useRef, useEffect, useCallback } from 'react';
import axios from 'axios';
import QuestionWizard from './QuestionWizard';

const API = '/api/records';

// ── QA Ring (re-exported for App.jsx) ────────────────────────────────────────
const CIRC = 289;
export function QARing({ score = 0, status = 'pending' }) {
    const colors = { passed: '#00e5a0', warnings: '#ffbe0b', failed: '#ff4d6d', pending: '#6c63ff' };
    const clr = colors[status] || '#6c63ff';
    const offset = CIRC - (score / 100) * CIRC;
    return (
        <div className="qa-score-ring-wrap">
            <div className="qa-score-ring">
                <svg viewBox="0 0 106 106" width="106" height="106">
                    <circle className="qa-score-track" cx="53" cy="53" r="46" />
                    <circle className="qa-score-fill" cx="53" cy="53" r="46"
                        strokeDasharray={CIRC} strokeDashoffset={offset} stroke={clr} />
                </svg>
                <div className="qa-score-number" style={{ color: clr }}>
                    {score}<span style={{ fontSize: '0.8rem', color: '#888' }}>%</span>
                </div>
            </div>
            <div className="qa-score-label">QA Score</div>
            <span className={`qa-status-badge ${status}`}>
                {status === 'passed' && '✅ Passed'}
                {status === 'warnings' && '⚠️ Warnings'}
                {status === 'failed' && '❌ Failed'}
                {status === 'pending' && '⏳ Pending'}
            </span>
        </div>
    );
}

// ── Detected field tile (read-only, voice-filled) ─────────────────────────────
function FieldTile({ label, value, icon }) {
    const hasValue = value && value !== 'unknown' && String(value) !== '0';
    return (
        <div className="voice-field-tile" data-detected={hasValue ? 'yes' : 'no'}>
            <div className="voice-field-icon">{icon}</div>
            <div className="voice-field-body">
                <div className="voice-field-label">{label}</div>
                <div className={`voice-field-value ${hasValue ? 'filled' : 'empty'}`}>
                    {hasValue ? String(value) : '—  not detected'}
                </div>
            </div>
            {hasValue && <div className="voice-field-check">✓</div>}
        </div>
    );
}

// ── Empty parsed state ────────────────────────────────────────────────────────
const emptyParsed = { projectId: '', material: '', quantity: 0, condition: 'unknown', location: '', date: '' };

// ── Main Component ────────────────────────────────────────────────────────────
export default function VoiceRecorder({ onSaved }) {
    const [micState, setMicState] = useState('idle');
    const [transcript, setTranscript] = useState('');
    const [interim, setInterim] = useState('');
    const [confidence, setConfidence] = useState(0);
    const [parsed, setParsed] = useState(emptyParsed);
    const [qaResult, setQaResult] = useState(null);
    const [saving, setSaving] = useState(false);

    // ── Wizard state ───────────────────────────────────────────────────────────
    const [showWizard, setShowWizard] = useState(false);
    const [wizardDone, setWizardDone] = useState(false);
    const [followUp, setFollowUp] = useState({});

    const recognitionRef = useRef(null);

    // ── Live QA + auto-detect on new transcript ────────────────────────────────
    useEffect(() => {
        if (!transcript.trim()) { setQaResult(null); setParsed(emptyParsed); return; }
        const timer = setTimeout(async () => {
            try {
                const { data } = await axios.post(`${API}/qa-check`, {
                    rawText: transcript,
                    confidenceScore: confidence || 0.8,
                });
                setQaResult(data);
                setParsed(data.parsed || emptyParsed);
            } catch { /* silent */ }
        }, 500);
        return () => clearTimeout(timer);
    }, [transcript, confidence]);

    // Show wizard once transcript is final and mic has stopped
    useEffect(() => {
        if (transcript.trim() && micState === 'idle' && !wizardDone) {
            // Small delay so QA results paint first
            const t = setTimeout(() => setShowWizard(true), 600);
            return () => clearTimeout(t);
        }
    }, [transcript, micState, wizardDone]);

    // ── Speech recognition ─────────────────────────────────────────────────────
    const startRecording = useCallback(() => {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
            alert('Speech Recognition not supported. Please use Chrome or Edge.');
            return;
        }
        // Clear previous on new recording
        setTranscript(''); setInterim(''); setConfidence(0);
        setParsed(emptyParsed); setQaResult(null);
        setShowWizard(false); setWizardDone(false); setFollowUp({});

        const rec = new SR();
        recognitionRef.current = rec;
        rec.lang = 'en-IN';
        rec.continuous = false;
        rec.interimResults = true;
        rec.maxAlternatives = 1;

        rec.onstart = () => setMicState('recording');
        rec.onerror = () => setMicState('idle');
        rec.onend = () => { setMicState('idle'); setInterim(''); };
        rec.onresult = e => {
            let fin = '', tmp = '';
            for (const r of e.results) {
                if (r.isFinal) { fin += r[0].transcript; setConfidence(r[0].confidence); }
                else tmp += r[0].transcript;
            }
            if (fin) setTranscript(fin.trim());
            setInterim(tmp);
        };
        rec.start();
    }, []);

    const stopRecording = () => { recognitionRef.current?.stop(); setMicState('idle'); };

    const clearAll = () => {
        setTranscript(''); setInterim(''); setConfidence(0);
        setParsed(emptyParsed); setQaResult(null); setMicState('idle');
        setShowWizard(false); setWizardDone(false); setFollowUp({});
    };

    // ── Wizard complete ────────────────────────────────────────────────────────
    const handleWizardDone = (answers) => {
        setFollowUp(answers);
        setWizardDone(true);
    };

    // ── Save ───────────────────────────────────────────────────────────────────
    const saveRecord = async () => {
        setSaving(true);
        try {
            await axios.post(API, {
                rawText: transcript || 'voice entry',
                confidenceScore: confidence || 0.8,
                formTemplate: 'site-inspection',
                agentId: 'field-agent-01',
                ...parsed,
                // All follow-up answers (only those the wizard actually asked)
                ...Object.fromEntries(
                    Object.entries(followUp).map(([k, v]) => {
                        if (k === 'rating') return [k, Number(v)];
                        if (k === 'labourCount') return [k, parseInt(v, 10) || undefined];
                        return [k, v];
                    })
                ),
            });
            clearAll();
            onSaved();
        } catch (err) {
            console.error(err);
        } finally {
            setSaving(false);
        }
    };

    const isRecording = micState === 'recording';
    const hasTranscript = !!transcript.trim();
    const confPct = `${Math.round(confidence * 100)}%`;
    const confClr = confidence > 0.75 ? 'var(--clr-success)' : confidence > 0.5 ? 'var(--clr-warn)' : 'var(--clr-danger)';

    return (
        <div>
            {/* ── Mic Button ───────────────────────────────────────────────────── */}
            <div className="mic-row">
                <button
                    className={`mic-btn${isRecording ? ' recording' : ''}`}
                    onClick={isRecording ? stopRecording : startRecording}
                    title={isRecording ? 'Stop' : 'Start recording'}
                >
                    {isRecording ? '⏹' : '🎤'}
                </button>
                <div style={{ flex: 1 }}>
                    <div className="mic-status">
                        {isRecording
                            ? <><strong style={{ color: 'var(--clr-danger)' }}>● REC</strong> — Say: <em style={{ color: 'var(--clr-muted)' }}>
                                "Project 101, 50 bags of cement, good condition, at Block A"
                            </em></>
                            : <span>🎤 Press mic and speak — fields fill automatically</span>}
                    </div>
                    {isRecording && (
                        <div style={{ display: 'flex', gap: 3, alignItems: 'center', height: 22, marginTop: 7 }}>
                            {[...Array(12)].map((_, i) => (
                                <div key={i} style={{
                                    width: 3, borderRadius: 2, background: 'var(--clr-accent)',
                                    animation: `wave ${0.35 + i * 0.06}s ease-in-out infinite alternate`,
                                    height: `${6 + Math.floor(Math.random() * 16)}px`,
                                }} />
                            ))}
                            <style>{`@keyframes wave{from{transform:scaleY(.3)}to{transform:scaleY(1)}}`}</style>
                        </div>
                    )}
                </div>
            </div>

            {/* ── Transcript ────────────────────────────────────────────────────── */}
            <div className={`transcript-wrap${isRecording ? ' active' : ''}`} style={{ minHeight: 70, marginBottom: 16 }}>
                {!transcript && !interim
                    ? <span className="transcript-placeholder">🎙️ Your speech will appear here in real-time…</span>
                    : <><span>{transcript}</span><span className="transcript-interim"> {interim}</span></>}
            </div>

            {/* ── Confidence bar ────────────────────────────────────────────────── */}
            {confidence > 0 && (
                <div className="confidence-bar-wrap">
                    <div className="confidence-label">
                        <span>Speech Confidence</span>
                        <span style={{ color: confClr, fontWeight: 600 }}>{confPct}</span>
                    </div>
                    <div className="confidence-track">
                        <div className="confidence-fill" style={{ width: confPct }} />
                    </div>
                </div>
            )}

            {/* ── Voice-Detected Fields (read-only tiles) ───────────────────────── */}
            <div style={{ margin: '18px 0 4px' }}>
                <div className="card-title" style={{ marginBottom: 10 }}>
                    🔎 Voice-Detected Fields
                    <span style={{ fontWeight: 400, fontSize: '0.72rem', color: 'var(--clr-muted)', marginLeft: 8 }}>
                        (auto-populated from speech · not editable)
                    </span>
                </div>
                <div className="voice-fields-grid">
                    <FieldTile label="Project ID" icon="🏗️" value={parsed.projectId} />
                    <FieldTile label="Material" icon="🧱" value={parsed.material} />
                    <FieldTile label="Quantity" icon="📦" value={parsed.quantity > 0 ? parsed.quantity : ''} />
                    <FieldTile label="Condition" icon="🔍" value={parsed.condition !== 'unknown' ? parsed.condition : ''} />
                    <FieldTile label="Location" icon="📍" value={parsed.location} />
                    <FieldTile label="Date" icon="📅" value={parsed.date} />
                </div>
            </div>

            {/* ── QA Flags inline ───────────────────────────────────────────────── */}
            {qaResult?.qaFlags?.length > 0 && (
                <div className="qa-flags" style={{ marginTop: 14, marginBottom: 10 }}>
                    {qaResult.qaFlags.map((f, i) => (
                        <div key={i} className={`qa-flag ${f.severity}`}>
                            <span className="qa-flag-icon">{f.severity === 'error' ? '❌' : '⚠️'}</span>
                            <div className="qa-flag-text">
                                <strong>{f.field}</strong>
                                <span>{f.issue}</span>
                            </div>
                        </div>
                    ))}
                </div>
            )}
            {qaResult?.qaFlags?.length === 0 && hasTranscript && (
                <div className="qa-clear">🎉 All QA checks passed!</div>
            )}

            {/* ── Follow-Up Question Wizard ─────────────────────────────────────── */}
            {showWizard && hasTranscript && !isRecording && (
                <div style={{ marginTop: 20 }}>
                    <QuestionWizard
                        parsed={parsed}
                        rawText={transcript}
                        onDone={handleWizardDone}
                    />
                </div>
            )}

            {/* ── Actions ───────────────────────────────────────────────────────── */}
            <div className="action-row" style={{ marginTop: 16 }}>
                <button
                    className="btn btn-success"
                    onClick={saveRecord}
                    disabled={!hasTranscript || saving || !wizardDone}
                    title={!wizardDone && hasTranscript ? 'Please answer the follow-up questions first' : ''}
                >
                    {saving ? '⏳ Saving…' : wizardDone ? '💾 Save Record' : '💬 Answer questions to save'}
                </button>
                <button className="btn btn-ghost" onClick={clearAll} disabled={!hasTranscript && !interim}>
                    🗑 Clear
                </button>
            </div>
        </div>
    );
}