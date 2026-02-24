import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import VoiceRecorder, { QARing } from './components/VoiceRecorder';

const API = '/api/records';

const qaColor = {
    passed: 'var(--clr-success)',
    warnings: 'var(--clr-warn)',
    failed: 'var(--clr-danger)',
    pending: 'var(--clr-muted)'
};

function StatusBadge({ status }) {
    const icons = { passed: '✅', warnings: '⚠️', failed: '❌', pending: '⏳' };
    return (
        <span className={`qa-status-badge ${status}`} style={{ marginTop: 0 }}>
            {icons[status]} {status}
        </span>
    );
}

function Toast({ msg, type, onDone }) {
    useEffect(() => {
        const t = setTimeout(onDone, 3200);
        return () => clearTimeout(t);
    }, [onDone]);
    return <div className={`toast ${type}`}>{msg}</div>;
}

export default function App() {
    const [records, setRecords] = useState([]);
    const [stats, setStats] = useState(null);
    const [dbOk, setDbOk] = useState(false);
    const [toast, setToast] = useState(null);

    // Selected record for detail QA view
    const [selected, setSelected] = useState(null);

    const showToast = (msg, type = 'info') => setToast({ msg, type });

    // ── Fetch health, stats, records ────────────────────────────────────────
    const fetchAll = useCallback(async () => {
        try {
            const [health, statsRes, recsRes] = await Promise.all([
                axios.get('/api/health'),
                axios.get(`${API}/stats`),
                axios.get(API),
            ]);
            setDbOk(health.data.db === 'connected');
            setStats(statsRes.data);
            setRecords(recsRes.data);
        } catch {
            setDbOk(false);
        }
    }, []);

    useEffect(() => { fetchAll(); }, [fetchAll]);

    // ── Delete record ────────────────────────────────────────────────────────
    const deleteRecord = async (id) => {
        try {
            await axios.delete(`${API}/${id}`);
            setRecords(r => r.filter(x => x._id !== id));
            if (selected?._id === id) setSelected(null);
            showToast('Record deleted', 'error');
            fetchAll();
        } catch { showToast('Delete failed', 'error'); }
    };

    const onSaved = () => {
        showToast('✅ Record saved with QA analysis!', 'success');
        fetchAll();
    };

    const avgConf = stats ? Math.round(stats.avgConfidence * 100) : 0;

    return (
        <div className="app-wrapper">
            {/* ══ Header ══════════════════════════════════════════════════════════ */}
            <header className="app-header">
                <div className="app-logo">
                    <div className="app-logo-icon">🎙️</div>
                    <div>
                        <h1>VoiceField</h1>
                        <span>AI-Powered Field Data Collection + QA</span>
                    </div>
                </div>
                <div className="db-badge">
                    <div className={`db-dot ${dbOk ? 'ok' : 'fail'}`} />
                    {dbOk ? 'MongoDB Connected' : 'DB Offline'}
                </div>
            </header>

            {/* ══ Stats ═══════════════════════════════════════════════════════════ */}
            <div className="stats-bar">
                <div className="stat-card">
                    <div className="stat-label">Total Records</div>
                    <div className="stat-value purple">{stats?.total ?? '—'}</div>
                </div>
                <div className="stat-card">
                    <div className="stat-label">QA Passed</div>
                    <div className="stat-value green">{stats?.passed ?? '—'}</div>
                </div>
                <div className="stat-card">
                    <div className="stat-label">Warnings</div>
                    <div className="stat-value yellow">{stats?.warnings ?? '—'}</div>
                </div>
                <div className="stat-card">
                    <div className="stat-label">Avg Confidence</div>
                    <div className="stat-value" style={{ color: avgConf > 75 ? 'var(--clr-success)' : avgConf > 50 ? 'var(--clr-warn)' : 'var(--clr-danger)' }}>
                        {stats ? `${avgConf}%` : '—'}
                    </div>
                </div>
            </div>

            {/* ══ Two-column: Voice Input | QA Panel ══════════════════════════════ */}
            <div className="two-col">
                {/* Voice input card */}
                <div className="glass-card">
                    <div className="card-title">🎙 Voice Input</div>
                    <VoiceRecorder onSaved={onSaved} />
                </div>

                {/* QA Detail panel */}
                <div className="glass-card" style={{ position: 'sticky', top: 20 }}>
                    <div className="card-title">🔍 QA Analysis</div>

                    {selected ? (
                        <>
                            <QARing score={selected.qaScore} status={selected.qaStatus} />
                            <div style={{ marginBottom: 14 }}>
                                <div style={{ fontSize: '0.75rem', color: 'var(--clr-muted)', marginBottom: 6 }}>
                                    Confidence: <strong style={{ color: selected.confidenceScore > 0.75 ? 'var(--clr-success)' : 'var(--clr-warn)' }}>
                                        {Math.round(selected.confidenceScore * 100)}%
                                    </strong>
                                </div>
                                <div style={{ fontSize: '0.8rem', color: 'var(--clr-muted)', fontStyle: 'italic', lineHeight: 1.5, background: 'rgba(0,0,0,0.2)', borderRadius: 8, padding: '8px 12px' }}>
                                    "{selected.rawText}"
                                </div>
                            </div>

                            <div className="qa-flags">
                                {selected.qaFlags?.length === 0 && (
                                    <div className="qa-clear">🎉 All checks passed! No issues found.</div>
                                )}
                                {selected.qaFlags?.map((f, i) => (
                                    <div key={i} className={`qa-flag ${f.severity}`}>
                                        <span className="qa-flag-icon">{f.severity === 'error' ? '❌' : '⚠️'}</span>
                                        <div className="qa-flag-text">
                                            <strong>{f.field}</strong>
                                            <span>{f.issue}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <button className="btn btn-ghost" style={{ marginTop: 18, width: '100%' }} onClick={() => setSelected(null)}>
                                ← Back to overview
                            </button>
                        </>
                    ) : (
                        <>
                            <QARing
                                score={stats?.total ? Math.round(((stats.passed + stats.warnings * 0.5) / stats.total) * 100) : 0}
                                status={stats?.total ? (stats.failed > stats.total / 2 ? 'failed' : stats.warnings > 0 ? 'warnings' : 'passed') : 'pending'}
                            />
                            <p style={{ textAlign: 'center', color: 'var(--clr-muted)', fontSize: '0.82rem', marginTop: 12 }}>
                                Click any row in the table below to inspect its QA flags
                            </p>
                        </>
                    )}
                </div>
            </div>

            {/* ══ Records Table ═══════════════════════════════════════════════════ */}
            <div className="records-section">
                <div className="records-header">
                    <span className="records-title">📋 Session Records</span>
                    <span className="records-count">{records.length} entries</span>
                </div>

                <div className="table-wrap glass-card" style={{ padding: 0 }}>
                    <table>
                        <thead>
                            <tr>
                                <th>Transcript</th>
                                <th>Material</th>
                                <th>Qty</th>
                                <th>Condition</th>
                                <th>Location</th>
                                <th>Confidence</th>
                                <th>QA Score</th>
                                <th>Status</th>
                                <th>Time</th>
                                <th></th>
                            </tr>
                        </thead>
                        <tbody>
                            {records.length === 0 && (
                                <tr><td colSpan={10}><div className="table-empty">🎤 No records yet — speak something above to get started!</div></td></tr>
                            )}
                            {records.map(r => (
                                <tr
                                    key={r._id}
                                    style={{ cursor: 'pointer', outline: selected?._id === r._id ? `2px solid ${qaColor[r.qaStatus]}` : 'none' }}
                                    onClick={() => setSelected(r)}
                                >
                                    <td><div className="tbl-transcript" title={r.rawText}>{r.rawText}</div></td>
                                    <td>{r.material || <span style={{ color: 'var(--clr-muted)' }}>—</span>}</td>
                                    <td>{r.quantity > 0 ? r.quantity : <span style={{ color: 'var(--clr-muted)' }}>—</span>}</td>
                                    <td>{r.condition !== 'unknown' ? r.condition : <span style={{ color: 'var(--clr-muted)' }}>—</span>}</td>
                                    <td>{r.location || <span style={{ color: 'var(--clr-muted)' }}>—</span>}</td>
                                    <td>
                                        <div className="tbl-conf-bar">
                                            <div className="tbl-conf-track">
                                                <div className="tbl-conf-fill" style={{ width: `${Math.round((r.confidenceScore || 0) * 100)}%` }} />
                                            </div>
                                            <span className="tbl-conf-num">{Math.round((r.confidenceScore || 0) * 100)}%</span>
                                        </div>
                                    </td>
                                    <td>
                                        <strong style={{ color: qaColor[r.qaStatus] }}>{r.qaScore}</strong>
                                    </td>
                                    <td><StatusBadge status={r.qaStatus} /></td>
                                    <td style={{ color: 'var(--clr-muted)', fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                                        {r.createdAt ? new Date(r.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}
                                    </td>
                                    <td onClick={e => e.stopPropagation()}>
                                        <button className="tbl-del" onClick={() => deleteRecord(r._id)} title="Delete">🗑</button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* ══ Toast ═══════════════════════════════════════════════════════════ */}
            {toast && <Toast {...toast} onDone={() => setToast(null)} />}
        </div>
    );
}
