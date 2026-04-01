import { useState, useEffect, useCallback, useMemo } from "react";

// ─── Constants ───
const HOURLY_RATE = 15.5;
const MONTHLY_LIMIT = 165;
const MONTHLY_MINUTES_LIMIT = (MONTHLY_LIMIT / HOURLY_RATE) * 60; // ~638.71 min = 10h 38min 42s

const CATEGORIES = {
  oncourt: { label: "On Court", sub: "Training & Unterricht", color: "#E85D1A", icon: "📍" },
  admin: { label: "Administrativ", sub: "Büro & Organisation", color: "#2D6B1E", icon: "📋" },
};

const TYPE_OPTIONS = {
  oncourt: ["Einzelstunde", "Gruppenstunde", "Ballmaschine", "Platzpflege", "Sonstiges"],
  admin: ["Buchhaltung", "E-Mail", "Planung", "Telefon", "Social Media", "Sonstiges"],
};

const VIEWS = { today: "Heute", week: "Woche", month: "Monat", total: "Gesamt" };

// ─── Helpers ───
const fmt = (min) => {
  const rounded = Math.round(Math.abs(min));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
};

const fmtEuro = (min) => `${((min / 60) * HOURLY_RATE).toFixed(2)}€`;

const toKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseDate = (s) => new Date(s + "T00:00:00");

const getMonday = (d) => {
  const dt = new Date(d);
  const day = dt.getDay();
  const diff = dt.getDate() - day + (day === 0 ? -6 : 1);
  dt.setDate(diff);
  return dt;
};

const getMonthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const MONTHS_DE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

const dayOfWeekDE = (d) => {
  const days = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
  return days[d.getDay()];
};

const uuid = () => crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);

// ─── Storage via API routes (Vercel KV) ───
async function apiGet(key) {
  try {
    const res = await fetch(`/api/kv?key=${key}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data.value ? JSON.parse(data.value) : null;
  } catch { return null; }
}

async function apiSet(key, value) {
  try {
    await fetch('/api/kv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, value: JSON.stringify(value) })
    });
  } catch (e) { console.error("Save failed:", e); }
}

const STORAGE_KEY = "zeiterfassung-entries";
const PAYOUTS_KEY = "zeiterfassung-payouts";

async function loadEntries() { return (await apiGet(STORAGE_KEY)) || []; }
async function saveEntries(entries) { await apiSet(STORAGE_KEY, entries); }
async function loadPayouts() { return (await apiGet(PAYOUTS_KEY)) || []; }
async function savePayouts(payouts) { await apiSet(PAYOUTS_KEY, payouts); }

// ─── Main App ───
export default function App() {
  const [view, setView] = useState("today");
  const [entries, setEntries] = useState([]);
  const [payouts, setPayouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [selectedMonth, setSelectedMonth] = useState(getMonthKey(new Date()));
  const [editingEntry, setEditingEntry] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    Promise.all([loadEntries(), loadPayouts()]).then(([e, p]) => {
      setEntries(e);
      setPayouts(p);
      setLoading(false);
    });
  }, []);

  const persist = useCallback(async (newEntries) => {
    setEntries(newEntries);
    await saveEntries(newEntries);
  }, []);

  const persistPayouts = useCallback(async (newPayouts) => {
    setPayouts(newPayouts);
    await savePayouts(newPayouts);
  }, []);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  };

  const addEntry = async (entry) => {
    const newEntries = [...entries, { ...entry, id: uuid(), created_at: new Date().toISOString() }];
    await persist(newEntries);
    showToast("Eintrag gespeichert");
  };

  const updateEntry = async (updated) => {
    const newEntries = entries.map((e) => (e.id === updated.id ? updated : e));
    await persist(newEntries);
    setEditingEntry(null);
    showToast("Eintrag aktualisiert");
  };

  const deleteEntry = async (id) => {
    setConfirmDeleteId(id);
  };

  const confirmDelete = async () => {
    if (confirmDeleteId) {
      await persist(entries.filter((e) => e.id !== confirmDeleteId));
      setConfirmDeleteId(null);
      showToast("Eintrag gelöscht");
    }
  };

  const addPayout = async (payout) => {
    const newPayouts = [...payouts, { ...payout, id: uuid(), created_at: new Date().toISOString() }];
    await persistPayouts(newPayouts);
    setShowPayoutModal(false);
    showToast("Auszahlung markiert");
  };

  // ─── Savings Calc ───
  const savingsData = useMemo(() => {
    const monthMap = {};
    entries.forEach((e) => {
      const mk = e.date.slice(0, 7);
      if (!monthMap[mk]) monthMap[mk] = 0;
      monthMap[mk] += e.duration;
    });

    const months = Object.keys(monthMap).sort();
    let carryOver = 0;
    const result = {};

    months.forEach((mk) => {
      const totalMin = monthMap[mk];
      const paidMin = Math.min(totalMin, MONTHLY_MINUTES_LIMIT);
      const savedMin = Math.max(0, totalMin - MONTHLY_MINUTES_LIMIT);
      const monthPayouts = payouts
        .filter((p) => p.month === mk)
        .reduce((sum, p) => sum + p.minutes, 0);

      carryOver = carryOver + savedMin - monthPayouts;
      result[mk] = { totalMin, paidMin, savedMin, monthPayouts, carryOver, carried: carryOver };
    });

    return { months: result, totalSaved: carryOver };
  }, [entries, payouts]);

  const exportCSV = (scope) => {
    let filtered = entries;
    let filename = "zeiterfassung";

    if (scope === "today") {
      const dk = toKey(selectedDate);
      filtered = entries.filter((e) => e.date === dk);
      filename += `_${dk}`;
    } else if (scope === "week") {
      const mon = getMonday(selectedDate);
      const sun = new Date(mon);
      sun.setDate(sun.getDate() + 6);
      const monK = toKey(mon), sunK = toKey(sun);
      filtered = entries.filter((e) => e.date >= monK && e.date <= sunK);
      filename += `_KW_${toKey(mon)}`;
    } else if (scope === "month") {
      filtered = entries.filter((e) => e.date.startsWith(selectedMonth));
      filename += `_${selectedMonth}`;
    } else {
      filename += "_gesamt";
    }

    filtered.sort((a, b) => a.date.localeCompare(b.date));

    const header = "Datum,Kategorie,Tätigkeit,Typ,Dauer (Min),Dauer (h),Betrag (€)\n";
    const rows = filtered.map((e) =>
      `${e.date},${CATEGORIES[e.category].label},"${e.activity}",${e.type},${e.duration},${(e.duration / 60).toFixed(2)},${((e.duration / 60) * HOURLY_RATE).toFixed(2)}`
    ).join("\n");

    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename + ".csv"; a.click();
    URL.revokeObjectURL(url);
    showToast("CSV exportiert");
  };

  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: "#FAF7F2" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 40, marginBottom: 12 }}>⏱</div>
        <div style={{ color: "#8B7D6B", fontSize: 14, letterSpacing: 2, textTransform: "uppercase" }}>Laden...</div>
      </div>
    </div>
  );

  return (
    <div style={{ background: "#FAF7F2", minHeight: "100vh", maxWidth: 900, margin: "0 auto", paddingBottom: 80 }}>
      {/* Header */}
      <header style={{ background: "#3B2F1E", color: "#FAF7F2", padding: "16px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", borderRadius: "0 0 16px 16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ width: 36, height: 36, borderRadius: "50%", background: "#3DA512", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>⏱</div>
          <div>
            <h1 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 26, margin: 0, letterSpacing: 2 }}>ZEITERFASSUNG</h1>
            <div style={{ fontSize: 11, opacity: 0.7, letterSpacing: 1 }}>VILSTAL TENNISSCHULE</div>
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 11, opacity: 0.7 }}>{dayOfWeekDE(new Date()).toUpperCase()}, {new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "long", year: "numeric" }).toUpperCase()}</div>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 28, letterSpacing: 1 }}>
            <Clock />
          </div>
        </div>
      </header>

      {/* Nav */}
      <nav style={{ display: "flex", gap: 4, padding: "12px 16px", background: "#FAF7F2", position: "sticky", top: 0, zIndex: 100 }}>
        {Object.entries(VIEWS).map(([k, label]) => (
          <button key={k} onClick={() => { setView(k); if (k === "today") setSelectedDate(new Date()); }} style={{
            flex: 1, padding: "10px 0", border: "none", borderRadius: 10,
            background: view === k ? "#3B2F1E" : "transparent",
            color: view === k ? "#FAF7F2" : "#8B7D6B",
            fontFamily: "'Bebas Neue', sans-serif", fontSize: 16, letterSpacing: 1.5,
            cursor: "pointer", transition: "all .2s"
          }}>{label}</button>
        ))}
      </nav>

      {/* Content */}
      <div style={{ padding: "0 16px" }}>
        {view === "today" && (
          <TodayView
            entries={entries} selectedDate={selectedDate} setSelectedDate={setSelectedDate}
            onAdd={addEntry} onDelete={deleteEntry} onEdit={setEditingEntry}
            savingsData={savingsData} exportCSV={exportCSV}
          />
        )}
        {view === "week" && (
          <WeekView entries={entries} selectedDate={selectedDate} setSelectedDate={setSelectedDate} exportCSV={exportCSV} />
        )}
        {view === "month" && (
          <MonthView
            entries={entries} selectedMonth={selectedMonth} setSelectedMonth={setSelectedMonth}
            savingsData={savingsData} exportCSV={exportCSV}
            onShowPayout={() => setShowPayoutModal(true)}
          />
        )}
        {view === "total" && (
          <TotalView entries={entries} savingsData={savingsData} payouts={payouts} exportCSV={exportCSV} />
        )}
      </div>

      {/* Edit Modal */}
      {editingEntry && (
        <Modal onClose={() => setEditingEntry(null)} title="Eintrag bearbeiten">
          <EntryForm
            initial={editingEntry}
            onSubmit={(data) => updateEntry({ ...editingEntry, ...data })}
            onCancel={() => setEditingEntry(null)}
          />
        </Modal>
      )}

      {/* Payout Modal */}
      {showPayoutModal && (
        <Modal onClose={() => setShowPayoutModal(false)} title="Auszahlung markieren">
          <PayoutForm
            selectedMonth={selectedMonth}
            maxMinutes={savingsData.totalSaved}
            onSubmit={addPayout}
            onCancel={() => setShowPayoutModal(false)}
          />
        </Modal>
      )}

      {/* Delete Confirm Modal */}
      {confirmDeleteId && (
        <Modal onClose={() => setConfirmDeleteId(null)} title="Eintrag löschen?">
          <div style={{ fontSize: 14, color: "#3B2F1E", marginBottom: 16 }}>Willst du diesen Eintrag wirklich löschen? Das kann nicht rückgängig gemacht werden.</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => setConfirmDeleteId(null)} style={{ flex: 1, padding: 12, border: "2px solid #E8E0D4", borderRadius: 10, background: "#fff", cursor: "pointer", fontSize: 14, fontWeight: 600, color: "#8B7D6B" }}>Abbrechen</button>
            <button onClick={confirmDelete} style={{ flex: 1, padding: 12, border: "none", borderRadius: 10, background: "#D4421A", color: "#fff", cursor: "pointer", fontSize: 14, fontWeight: 600 }}>Löschen</button>
          </div>
        </Modal>
      )}

      {/* Toast */}
      {toast && (
        <div style={{
          position: "fixed", bottom: 90, left: "50%", transform: "translateX(-50%)",
          background: "#3B2F1E", color: "#FAF7F2", padding: "10px 24px", borderRadius: 20,
          fontSize: 14, fontWeight: 600, zIndex: 200, boxShadow: "0 4px 20px rgba(0,0,0,.2)",
          animation: "fadeIn .3s"
        }}>{toast}</div>
      )}
    </div>
  );
}

// ─── Clock ───
function Clock() {
  const [t, setT] = useState(new Date());
  useEffect(() => { const i = setInterval(() => setT(new Date()), 1000); return () => clearInterval(i); }, []);
  return <span>{t.toLocaleTimeString("de-DE")}</span>;
}

// ─── Modal ───
function Modal({ children, onClose, title }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 300, padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#FAF7F2", borderRadius: 16, padding: 24, width: "100%", maxWidth: 420, maxHeight: "90vh", overflow: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 22, margin: 0, letterSpacing: 1 }}>{title}</h3>
          <button onClick={onClose} style={{ border: "none", background: "none", fontSize: 22, cursor: "pointer", color: "#8B7D6B" }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ─── Entry Form ───
function EntryForm({ initial, onSubmit, onCancel, defaultDate }) {
  const [category, setCategory] = useState(initial?.category || "oncourt");
  const [activity, setActivity] = useState(initial?.activity || "");
  const [duration, setDuration] = useState(initial?.duration || 60);
  const [type, setType] = useState(initial?.type || TYPE_OPTIONS.oncourt[0]);
  const [date, setDate] = useState(initial?.date || defaultDate || toKey(new Date()));

  useEffect(() => {
    if (!initial && defaultDate) setDate(defaultDate);
  }, [defaultDate, initial]);

  useEffect(() => {
    if (!initial) setType(TYPE_OPTIONS[category][0]);
  }, [category, initial]);

  const handleSubmit = () => {
    if (duration <= 0) return;
    onSubmit({ category, activity, duration: Number(duration), type, date });
    if (!initial) { setActivity(""); setDuration(60); }
  };

  const inputStyle = { width: "100%", padding: "10px 12px", border: "2px solid #E8E0D4", borderRadius: 10, fontSize: 14, background: "#fff", outline: "none" };
  const labelStyle = { fontSize: 11, fontWeight: 600, letterSpacing: 1, textTransform: "uppercase", color: "#8B7D6B", marginBottom: 4, display: "block" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8 }}>
        {Object.entries(CATEGORIES).map(([k, v]) => (
          <button key={k} onClick={() => setCategory(k)} style={{
            flex: 1, padding: "10px", border: `2px solid ${category === k ? v.color : "#E8E0D4"}`,
            borderRadius: 10, background: category === k ? v.color + "15" : "#fff",
            cursor: "pointer", textAlign: "center", transition: "all .2s"
          }}>
            <div style={{ fontSize: 16 }}>{v.icon}</div>
            <div style={{ fontSize: 12, fontWeight: 600, color: category === k ? v.color : "#8B7D6B" }}>{v.label}</div>
          </button>
        ))}
      </div>
      <div>
        <label style={labelStyle}>Tätigkeit</label>
        <input value={activity} onChange={(e) => setActivity(e.target.value)} placeholder={category === "oncourt" ? "z.B. Einzelstunde Max" : "z.B. Rechnungen schreiben"} style={inputStyle} />
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <div style={{ flex: 1 }}>
          <label style={labelStyle}>Dauer (Min)</label>
          <input type="number" value={duration} onChange={(e) => setDuration(e.target.value)} min={1} style={inputStyle} />
        </div>
        <div style={{ flex: 1 }}>
          <label style={labelStyle}>Typ</label>
          <select value={type} onChange={(e) => setType(e.target.value)} style={{ ...inputStyle, cursor: "pointer" }}>
            {TYPE_OPTIONS[category].map((t) => <option key={t}>{t}</option>)}
          </select>
        </div>
      </div>
      <div>
        <label style={labelStyle}>Datum</label>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
        {onCancel && <button onClick={onCancel} style={{ flex: 1, padding: 12, border: "2px solid #E8E0D4", borderRadius: 10, background: "#fff", cursor: "pointer", fontSize: 14, fontWeight: 600, color: "#8B7D6B" }}>Abbrechen</button>}
        <button onClick={handleSubmit} style={{ flex: 1, padding: 12, border: "none", borderRadius: 10, background: "#E85D1A", color: "#fff", cursor: "pointer", fontSize: 14, fontWeight: 600 }}>
          {initial ? "Speichern" : "+ Eintrag"}
        </button>
      </div>
    </div>
  );
}

// ─── Payout Form ───
function PayoutForm({ selectedMonth, maxMinutes, onSubmit, onCancel }) {
  const [minutes, setMinutes] = useState(60);
  const [note, setNote] = useState("");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ background: "#E8E0D4", borderRadius: 10, padding: 12, fontSize: 13 }}>
        <strong>Verfügbares Guthaben:</strong> {fmt(maxMinutes)} ({fmtEuro(maxMinutes)})
      </div>
      <div>
        <label style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1, textTransform: "uppercase", color: "#8B7D6B", marginBottom: 4, display: "block" }}>Minuten auszahlen</label>
        <input type="number" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} min={1} max={maxMinutes}
          style={{ width: "100%", padding: "10px 12px", border: "2px solid #E8E0D4", borderRadius: 10, fontSize: 14, background: "#fff" }} />
        <div style={{ fontSize: 12, color: "#8B7D6B", marginTop: 4 }}>= {fmtEuro(minutes)}</div>
      </div>
      <div>
        <label style={{ fontSize: 11, fontWeight: 600, letterSpacing: 1, textTransform: "uppercase", color: "#8B7D6B", marginBottom: 4, display: "block" }}>Notiz (optional)</label>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="z.B. Auszahlung April"
          style={{ width: "100%", padding: "10px 12px", border: "2px solid #E8E0D4", borderRadius: 10, fontSize: 14, background: "#fff" }} />
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={onCancel} style={{ flex: 1, padding: 12, border: "2px solid #E8E0D4", borderRadius: 10, background: "#fff", cursor: "pointer", fontWeight: 600, color: "#8B7D6B" }}>Abbrechen</button>
        <button onClick={() => { if (minutes > 0 && minutes <= maxMinutes) onSubmit({ month: selectedMonth, minutes, note, date: new Date().toISOString() }); }}
          style={{ flex: 1, padding: 12, border: "none", borderRadius: 10, background: "#3DA512", color: "#fff", cursor: "pointer", fontWeight: 600 }}>
          Auszahlung bestätigen
        </button>
      </div>
    </div>
  );
}

// ─── Stats Row ───
function StatsRow({ entries, label }) {
  const oncourt = entries.filter((e) => e.category === "oncourt").reduce((s, e) => s + e.duration, 0);
  const admin = entries.filter((e) => e.category === "admin").reduce((s, e) => s + e.duration, 0);
  const total = oncourt + admin;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginBottom: 16 }}>
      {[
        { label: label || "Gesamt", val: fmt(total), color: "#3B2F1E" },
        { label: "On Court", val: fmt(oncourt), color: "#E85D1A" },
        { label: "Administrativ", val: fmt(admin), color: "#2D6B1E" },
      ].map((s) => (
        <div key={s.label} style={{ background: "#fff", border: "2px solid #E8E0D4", borderRadius: 12, padding: "10px 8px", textAlign: "center" }}>
          <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: 1, textTransform: "uppercase", color: "#8B7D6B" }}>{s.label}</div>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 24, color: s.color, letterSpacing: 1 }}>{s.val}</div>
        </div>
      ))}
    </div>
  );
}

// ─── 165€ Tracker ───
function BudgetTracker({ monthMinutes, savingsMonth }) {
  const pct = Math.min(100, (monthMinutes / MONTHLY_MINUTES_LIMIT) * 100);
  const isOver = monthMinutes > MONTHLY_MINUTES_LIMIT;
  const overMin = Math.max(0, monthMinutes - MONTHLY_MINUTES_LIMIT);

  return (
    <div style={{ background: "#fff", border: "2px solid #E8E0D4", borderRadius: 16, padding: 16, marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 18, letterSpacing: 1, color: "#3B2F1E" }}>
          💰 MONATSBUDGET
        </div>
        <div style={{ fontSize: 12, color: "#8B7D6B" }}>
          {isOver ? `${MONTHLY_LIMIT.toFixed(2)}€` : fmtEuro(monthMinutes)} / {MONTHLY_LIMIT}€
        </div>
      </div>

      {/* Progress bar */}
      <div style={{ position: "relative", height: 28, background: "#F0EBE3", borderRadius: 14, overflow: "hidden", marginBottom: 8 }}>
        <div style={{
          height: "100%", borderRadius: 14,
          width: `${Math.min(pct, 100)}%`,
          background: isOver
            ? "linear-gradient(90deg, #E85D1A, #D4421A)"
            : `linear-gradient(90deg, #3DA512, #5BC62A)`,
          transition: "width .5s ease",
          display: "flex", alignItems: "center", justifyContent: "flex-end", paddingRight: 8,
        }}>
          {pct > 15 && <span style={{ fontSize: 11, fontWeight: 700, color: "#fff" }}>{Math.round(pct)}%</span>}
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
        <span style={{ color: "#8B7D6B" }}>0€</span>
        <span style={{ color: "#8B7D6B" }}>{fmt(MONTHLY_MINUTES_LIMIT)} ({MONTHLY_LIMIT}€)</span>
      </div>

      {isOver && (
        <div style={{
          marginTop: 12, padding: 12, borderRadius: 12,
          background: "linear-gradient(135deg, #E85D1A15, #E85D1A08)",
          border: "1px solid #E85D1A30"
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
            <span style={{ fontSize: 16 }}>🏦</span>
            <span style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 16, color: "#E85D1A", letterSpacing: 1 }}>ANSPARKONTO</span>
          </div>
          <div style={{ fontSize: 13, color: "#3B2F1E" }}>
            <strong>+{fmt(overMin)}</strong> ({fmtEuro(overMin)}) diesen Monat angespart
          </div>
          {savingsMonth && savingsMonth.carryOver > 0 && (
            <div style={{ fontSize: 12, color: "#8B7D6B", marginTop: 4 }}>
              Gesamtguthaben: <strong>{fmt(savingsMonth.carryOver)}</strong> ({fmtEuro(savingsMonth.carryOver)})
            </div>
          )}
        </div>
      )}

      {!isOver && pct >= 80 && (
        <div style={{ marginTop: 8, padding: 8, borderRadius: 8, background: "#FFF3E0", fontSize: 12, color: "#E85D1A", textAlign: "center" }}>
          ⚠️ Fast am Limit! Noch {fmt(MONTHLY_MINUTES_LIMIT - monthMinutes)} bis zur Grenze.
        </div>
      )}
    </div>
  );
}

// ─── Entry List ───
function EntryList({ entries, onDelete, onEdit }) {
  if (!entries.length) return (
    <div style={{ textAlign: "center", padding: "32px 0", color: "#C4B9AA" }}>
      <div style={{ fontSize: 32, marginBottom: 8 }}>🕐</div>
      <div style={{ fontSize: 14 }}>Noch keine Einträge</div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {entries.sort((a, b) => b.created_at?.localeCompare(a.created_at)).map((e) => (
        <div key={e.id} style={{
          display: "flex", alignItems: "center", gap: 10, background: "#fff",
          border: "2px solid #E8E0D4", borderRadius: 12, padding: "10px 12px",
          borderLeft: `4px solid ${CATEGORIES[e.category]?.color || "#ccc"}`
        }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: "#3B2F1E", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {e.activity || e.type}
            </div>
            <div style={{ fontSize: 11, color: "#8B7D6B" }}>{e.type} · {e.date}</div>
          </div>
          <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 20, color: CATEGORIES[e.category]?.color, minWidth: 50, textAlign: "right" }}>
            {fmt(e.duration)}
          </div>
          {onEdit && <button onClick={() => onEdit(e)} style={{ border: "none", background: "none", cursor: "pointer", fontSize: 16, padding: 4 }}>✏️</button>}
          {onDelete && <button onClick={() => onDelete(e.id)} style={{ border: "none", background: "none", cursor: "pointer", fontSize: 16, padding: 4 }}>🗑</button>}
        </div>
      ))}
    </div>
  );
}

// ─── Today View ───
function TodayView({ entries, selectedDate, setSelectedDate, onAdd, onDelete, onEdit, savingsData, exportCSV }) {
  const [showMiniCal, setShowMiniCal] = useState(false);
  const dk = toKey(selectedDate);
  const dayEntries = entries.filter((e) => e.date === dk);
  const mk = getMonthKey(selectedDate);
  const monthEntries = entries.filter((e) => e.date.startsWith(mk));
  const monthMinutes = monthEntries.reduce((s, e) => s + e.duration, 0);

  const [calY, calM] = [selectedDate.getFullYear(), selectedDate.getMonth()];
  const calFirstDay = new Date(calY, calM, 1);
  const calLastDay = new Date(calY, calM + 1, 0);
  const calStartOffset = (calFirstDay.getDay() + 6) % 7;
  const calDaysInMonth = calLastDay.getDate();

  return (
    <div>
      {/* Date nav */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, position: "relative" }}>
        <button onClick={() => { const d = new Date(selectedDate); d.setDate(d.getDate() - 1); setSelectedDate(d); }}
          style={{ border: "none", background: "none", fontSize: 20, cursor: "pointer", color: "#8B7D6B" }}>◀</button>
        <div onClick={() => setShowMiniCal(!showMiniCal)} style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 20, letterSpacing: 1, color: "#3B2F1E", cursor: "pointer", userSelect: "none", display: "flex", alignItems: "center", gap: 6 }}>
          {selectedDate.toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })}
          <span style={{ fontSize: 12, color: "#8B7D6B", transition: "transform .2s", transform: showMiniCal ? "rotate(180deg)" : "rotate(0)" }}>▼</span>
        </div>
        <button onClick={() => { const d = new Date(selectedDate); d.setDate(d.getDate() + 1); setSelectedDate(d); }}
          style={{ border: "none", background: "none", fontSize: 20, cursor: "pointer", color: "#8B7D6B" }}>▶</button>

        {/* Mini Calendar Dropdown */}
        {showMiniCal && (
          <div style={{
            position: "absolute", top: "100%", left: "50%", transform: "translateX(-50%)",
            background: "#fff", border: "2px solid #E8E0D4", borderRadius: 14, padding: 14,
            zIndex: 50, boxShadow: "0 8px 30px rgba(0,0,0,.12)", width: 280,
            animation: "fadeIn .2s"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <button onClick={(e) => { e.stopPropagation(); const d = new Date(selectedDate); d.setMonth(d.getMonth() - 1, 1); setSelectedDate(d); }}
                style={{ border: "none", background: "none", fontSize: 16, cursor: "pointer", color: "#8B7D6B" }}>◀</button>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 16, letterSpacing: 1, color: "#3B2F1E" }}>
                {MONTHS_DE[calM].toUpperCase()} {calY}
              </div>
              <button onClick={(e) => { e.stopPropagation(); const d = new Date(selectedDate); d.setMonth(d.getMonth() + 1, 1); setSelectedDate(d); }}
                style={{ border: "none", background: "none", fontSize: 16, cursor: "pointer", color: "#8B7D6B" }}>▶</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2, textAlign: "center" }}>
              {WEEKDAYS.map((wd) => (
                <div key={wd} style={{ fontSize: 10, fontWeight: 600, color: "#8B7D6B", padding: "2px 0" }}>{wd}</div>
              ))}
              {Array.from({ length: calStartOffset }).map((_, i) => <div key={`ce${i}`} />)}
              {Array.from({ length: calDaysInMonth }, (_, i) => {
                const day = i + 1;
                const dayKey = `${calY}-${String(calM + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const isSelected = dayKey === dk;
                const isToday = dayKey === toKey(new Date());
                const hasEntries = entries.some((e) => e.date === dayKey);
                return (
                  <div key={day} onClick={() => { setSelectedDate(new Date(calY, calM, day)); setShowMiniCal(false); }}
                    style={{
                      padding: "5px 2px", borderRadius: 6, cursor: "pointer",
                      background: isSelected ? "#3B2F1E" : isToday ? "#3DA51215" : "transparent",
                      border: isToday && !isSelected ? "1.5px solid #3DA512" : "1.5px solid transparent",
                      transition: "all .15s"
                    }}>
                    <div style={{ fontSize: 12, fontWeight: isSelected || isToday ? 700 : 400, color: isSelected ? "#FAF7F2" : "#3B2F1E" }}>{day}</div>
                    {hasEntries && !isSelected && <div style={{ width: 4, height: 4, borderRadius: "50%", background: "#E85D1A", margin: "1px auto 0" }} />}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <StatsRow entries={dayEntries} label="Heute Gesamt" />
      <BudgetTracker monthMinutes={monthMinutes} savingsMonth={savingsData.months[mk]} />

      {/* Add entry */}
      <div style={{ background: "#fff", border: "2px solid #E8E0D4", borderRadius: 16, padding: 16, marginBottom: 16 }}>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 18, letterSpacing: 1, color: "#3B2F1E", marginBottom: 12 }}>+ NEUER EINTRAG</div>
        <EntryForm onSubmit={onAdd} defaultDate={dk} />
      </div>

      {/* Entry list */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 18, letterSpacing: 1, color: "#3B2F1E", marginBottom: 8 }}>EINTRÄGE</div>
        <EntryList entries={dayEntries} onDelete={onDelete} onEdit={onEdit} />
      </div>

      <button onClick={() => exportCSV("today")} style={{
        width: "100%", padding: 12, border: "2px solid #E8E0D4", borderRadius: 12,
        background: "#fff", cursor: "pointer", fontSize: 13, fontWeight: 600, color: "#8B7D6B"
      }}>📄 CSV Export (Heute)</button>
    </div>
  );
}

// ─── Week View ───
function WeekView({ entries, selectedDate, setSelectedDate, exportCSV }) {
  const monday = getMonday(selectedDate);
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(d.getDate() + i);
    return d;
  });

  const weekEntries = entries.filter((e) => {
    const ed = e.date;
    return ed >= toKey(weekDays[0]) && ed <= toKey(weekDays[6]);
  });

  const dayData = weekDays.map((d) => {
    const dk = toKey(d);
    const de = entries.filter((e) => e.date === dk);
    return {
      date: d, key: dk,
      oncourt: de.filter((e) => e.category === "oncourt").reduce((s, e) => s + e.duration, 0),
      admin: de.filter((e) => e.category === "admin").reduce((s, e) => s + e.duration, 0),
    };
  });

  const maxMin = Math.max(60, ...dayData.map((d) => d.oncourt + d.admin));

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <button onClick={() => { const d = new Date(selectedDate); d.setDate(d.getDate() - 7); setSelectedDate(d); }}
          style={{ border: "none", background: "none", fontSize: 20, cursor: "pointer", color: "#8B7D6B" }}>◀</button>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 20, letterSpacing: 1, color: "#3B2F1E" }}>
          KW {getWeekNumber(monday)} · {toKey(weekDays[0])} – {toKey(weekDays[6])}
        </div>
        <button onClick={() => { const d = new Date(selectedDate); d.setDate(d.getDate() + 7); setSelectedDate(d); }}
          style={{ border: "none", background: "none", fontSize: 20, cursor: "pointer", color: "#8B7D6B" }}>▶</button>
      </div>

      <StatsRow entries={weekEntries} label="Woche Gesamt" />

      {/* Bar chart */}
      <div style={{ background: "#fff", border: "2px solid #E8E0D4", borderRadius: 16, padding: 16, marginBottom: 16 }}>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 18, letterSpacing: 1, marginBottom: 12, color: "#3B2F1E" }}>
          📊 WOCHENÜBERSICHT
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "flex-end", height: 160 }}>
          {dayData.map((d, i) => {
            const total = d.oncourt + d.admin;
            const hOC = (d.oncourt / maxMin) * 140;
            const hAD = (d.admin / maxMin) * 140;
            const isToday = toKey(d.date) === toKey(new Date());
            return (
              <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                <div style={{ fontSize: 10, color: "#8B7D6B", fontWeight: 600 }}>{total > 0 ? fmt(total) : ""}</div>
                <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 1 }}>
                  <div style={{ height: hOC, background: "#E85D1A", borderRadius: "4px 4px 0 0", transition: "height .3s" }} />
                  <div style={{ height: hAD, background: "#2D6B1E", borderRadius: "0 0 4px 4px", transition: "height .3s" }} />
                </div>
                <div style={{ fontSize: 12, fontWeight: isToday ? 700 : 500, color: isToday ? "#E85D1A" : "#8B7D6B" }}>{WEEKDAYS[i]}</div>
              </div>
            );
          })}
        </div>
        <div style={{ display: "flex", gap: 16, justifyContent: "center", marginTop: 12 }}>
          <span style={{ fontSize: 11, color: "#8B7D6B" }}><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "#E85D1A", marginRight: 4 }} />On Court</span>
          <span style={{ fontSize: 11, color: "#8B7D6B" }}><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: "#2D6B1E", marginRight: 4 }} />Administrativ</span>
        </div>
      </div>

      {/* Day details */}
      {dayData.filter(d => d.oncourt + d.admin > 0).map((d) => (
        <div key={d.key} style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: "#8B7D6B", marginBottom: 4 }}>
            {d.date.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" })} — {fmt(d.oncourt + d.admin)}
          </div>
          <EntryList entries={entries.filter((e) => e.date === d.key)} />
        </div>
      ))}

      <button onClick={() => exportCSV("week")} style={{
        width: "100%", padding: 12, border: "2px solid #E8E0D4", borderRadius: 12,
        background: "#fff", cursor: "pointer", fontSize: 13, fontWeight: 600, color: "#8B7D6B", marginTop: 8
      }}>📄 CSV Export (Woche)</button>
    </div>
  );
}

// ─── Month View ───
function MonthView({ entries, selectedMonth, setSelectedMonth, savingsData, exportCSV, onShowPayout }) {
  const [y, m] = selectedMonth.split("-").map(Number);
  const monthEntries = entries.filter((e) => e.date.startsWith(selectedMonth));
  const monthMinutes = monthEntries.reduce((s, e) => s + e.duration, 0);

  const prevMonth = () => {
    const d = new Date(y, m - 2, 1);
    setSelectedMonth(getMonthKey(d));
  };
  const nextMonth = () => {
    const d = new Date(y, m, 1);
    setSelectedMonth(getMonthKey(d));
  };

  const firstDay = new Date(y, m - 1, 1);
  const lastDay = new Date(y, m, 0);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = lastDay.getDate();

  const dayTotals = {};
  monthEntries.forEach((e) => {
    const d = e.date.split("-")[2];
    dayTotals[Number(d)] = (dayTotals[Number(d)] || 0) + e.duration;
  });

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <button onClick={prevMonth} style={{ border: "none", background: "none", fontSize: 20, cursor: "pointer", color: "#8B7D6B" }}>◀</button>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 22, letterSpacing: 1, color: "#3B2F1E" }}>
          {MONTHS_DE[m - 1].toUpperCase()} {y}
        </div>
        <button onClick={nextMonth} style={{ border: "none", background: "none", fontSize: 20, cursor: "pointer", color: "#8B7D6B" }}>▶</button>
      </div>

      <StatsRow entries={monthEntries} label="Monat Gesamt" />
      <BudgetTracker monthMinutes={monthMinutes} savingsMonth={savingsData.months[selectedMonth]} />

      {/* Calendar */}
      <div style={{ background: "#fff", border: "2px solid #E8E0D4", borderRadius: 16, padding: 16, marginBottom: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, textAlign: "center" }}>
          {WEEKDAYS.map((d) => (
            <div key={d} style={{ fontSize: 11, fontWeight: 600, color: "#8B7D6B", padding: "4px 0" }}>{d}</div>
          ))}
          {Array.from({ length: startOffset }).map((_, i) => <div key={`e${i}`} />)}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const day = i + 1;
            const mins = dayTotals[day] || 0;
            const isToday = toKey(new Date()) === `${selectedMonth}-${String(day).padStart(2, "0")}`;
            return (
              <div key={day} style={{
                padding: "6px 2px", borderRadius: 8,
                background: mins > 0 ? "#E85D1A12" : isToday ? "#3DA51210" : "transparent",
                border: isToday ? "2px solid #3DA512" : "2px solid transparent",
              }}>
                <div style={{ fontSize: 13, fontWeight: isToday ? 700 : 400, color: "#3B2F1E" }}>{day}</div>
                {mins > 0 && <div style={{ fontSize: 9, color: "#E85D1A", fontWeight: 600 }}>{fmt(mins)}</div>}
              </div>
            );
          })}
        </div>
      </div>

      {/* Entries grouped by day */}
      {Array.from(new Set(monthEntries.map(e => e.date))).sort().reverse().map(date => (
        <div key={date} style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: "#8B7D6B", marginBottom: 4 }}>
            {parseDate(date).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" })}
          </div>
          <EntryList entries={monthEntries.filter(e => e.date === date)} />
        </div>
      ))}

      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button onClick={() => exportCSV("month")} style={{
          flex: 1, padding: 12, border: "2px solid #E8E0D4", borderRadius: 12,
          background: "#fff", cursor: "pointer", fontSize: 13, fontWeight: 600, color: "#8B7D6B"
        }}>📄 CSV Export</button>
        {savingsData.totalSaved > 0 && (
          <button onClick={onShowPayout} style={{
            flex: 1, padding: 12, border: "none", borderRadius: 12,
            background: "#3DA512", color: "#fff", cursor: "pointer", fontSize: 13, fontWeight: 600
          }}>💰 Auszahlung</button>
        )}
      </div>
    </div>
  );
}

// ─── Total View ───
function TotalView({ entries, savingsData, payouts, exportCSV }) {
  const allMonths = [...new Set(entries.map(e => e.date.slice(0, 7)))].sort().reverse();
  const totalMinutes = entries.reduce((s, e) => s + e.duration, 0);

  return (
    <div>
      <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 22, letterSpacing: 1, color: "#3B2F1E", marginBottom: 12 }}>
        GESAMTÜBERSICHT
      </div>

      <StatsRow entries={entries} label="Gesamt" />

      {/* Savings summary */}
      <div style={{ background: "#fff", border: "2px solid #E8E0D4", borderRadius: 16, padding: 16, marginBottom: 16 }}>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 18, letterSpacing: 1, color: "#3B2F1E", marginBottom: 12 }}>
          🏦 ANSPARKONTO GESAMT
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
          <div style={{ background: "#F0EBE3", borderRadius: 10, padding: 12, textAlign: "center" }}>
            <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: 1, color: "#8B7D6B", textTransform: "uppercase" }}>Guthaben</div>
            <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 28, color: "#3DA512" }}>{fmt(savingsData.totalSaved)}</div>
            <div style={{ fontSize: 12, color: "#8B7D6B" }}>{fmtEuro(savingsData.totalSaved)}</div>
          </div>
          <div style={{ background: "#F0EBE3", borderRadius: 10, padding: 12, textAlign: "center" }}>
            <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: 1, color: "#8B7D6B", textTransform: "uppercase" }}>Gesamt gearbeitet</div>
            <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 28, color: "#3B2F1E" }}>{fmt(totalMinutes)}</div>
            <div style={{ fontSize: 12, color: "#8B7D6B" }}>{fmtEuro(totalMinutes)}</div>
          </div>
        </div>

        {payouts.length > 0 && (
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: "#8B7D6B", marginBottom: 6, letterSpacing: 1, textTransform: "uppercase" }}>Auszahlungen</div>
            {payouts.sort((a, b) => b.date.localeCompare(a.date)).map((p) => (
              <div key={p.id} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid #E8E0D4", fontSize: 13 }}>
                <span style={{ color: "#8B7D6B" }}>{new Date(p.date).toLocaleDateString("de-DE")} {p.note && `— ${p.note}`}</span>
                <span style={{ fontWeight: 600, color: "#E85D1A" }}>-{fmt(p.minutes)} ({fmtEuro(p.minutes)})</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Month by month */}
      <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 18, letterSpacing: 1, color: "#3B2F1E", marginBottom: 8 }}>
        📅 NACH MONAT
      </div>
      {allMonths.map((mk) => {
        const me = entries.filter(e => e.date.startsWith(mk));
        const mTotal = me.reduce((s, e) => s + e.duration, 0);
        const mOC = me.filter(e => e.category === "oncourt").reduce((s, e) => s + e.duration, 0);
        const mAD = me.filter(e => e.category === "admin").reduce((s, e) => s + e.duration, 0);
        const sd = savingsData.months[mk];
        const [yy, mm] = mk.split("-").map(Number);

        return (
          <div key={mk} style={{ background: "#fff", border: "2px solid #E8E0D4", borderRadius: 12, padding: 12, marginBottom: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 16, letterSpacing: 1, color: "#3B2F1E" }}>
                {MONTHS_DE[mm - 1].toUpperCase()} {yy}
              </div>
              <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 20, color: "#3B2F1E" }}>{fmt(mTotal)}</div>
            </div>
            <div style={{ display: "flex", gap: 12, fontSize: 12, color: "#8B7D6B" }}>
              <span><span style={{ color: "#E85D1A", fontWeight: 600 }}>{fmt(mOC)}</span> On Court</span>
              <span><span style={{ color: "#2D6B1E", fontWeight: 600 }}>{fmt(mAD)}</span> Admin</span>
              {sd && sd.savedMin > 0 && (
                <span><span style={{ color: "#E85D1A", fontWeight: 600 }}>+{fmt(sd.savedMin)}</span> angespart</span>
              )}
            </div>
            <div style={{ height: 4, background: "#F0EBE3", borderRadius: 2, marginTop: 8, overflow: "hidden" }}>
              <div style={{
                height: "100%", borderRadius: 2,
                width: `${Math.min(100, (mTotal / MONTHLY_MINUTES_LIMIT) * 100)}%`,
                background: mTotal > MONTHLY_MINUTES_LIMIT ? "#E85D1A" : "#3DA512",
              }} />
            </div>
          </div>
        );
      })}

      <button onClick={() => exportCSV("all")} style={{
        width: "100%", padding: 12, border: "2px solid #E8E0D4", borderRadius: 12,
        background: "#fff", cursor: "pointer", fontSize: 13, fontWeight: 600, color: "#8B7D6B", marginTop: 8
      }}>📄 CSV Export (Gesamt)</button>
    </div>
  );
}

// ─── Week Number ───
function getWeekNumber(d) {
  const dt = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  return Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
}
