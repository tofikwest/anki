import React, { useEffect, useMemo, useRef, useState } from "react";


const LS_KEY = "anki_plus_data_v1";
const now = () => Date.now();
const todayStart = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const daysToMs = (d) => d * 24 * 60 * 60 * 1000;
const msToDays = (ms) => Math.max(1, Math.round(ms / (24 * 60 * 60 * 1000)));

const uid = () =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);



const defaultCardStats = () => ({
  ease: 2.5,
  interval: 0,
  repetitions: 0,
  lastReviewed: 0,
  nextDue: todayStart(),
  lapses: 0,
  totalReviews: 0,
  correctStreak: 0,
  wrongStreak: 0,
  new: true,
});

const DEFAULT_STATE = {
  decks: {}, // id -> deck
  cards: {}, // id -> card
  meta: {
    createdAt: now(),
    updatedAt: now(),
    version: 1,
  },
};

function loadState() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_STATE,
      ...parsed,
    };
  } catch (e) {
    console.error("Failed to parse state from localStorage", e);
    return DEFAULT_STATE;
  }
}

function saveState(state) {
  try {
    const s = { ...state, meta: { ...state.meta, updatedAt: now() } };
    localStorage.setItem(LS_KEY, JSON.stringify(s));
  } catch (e) {
    console.error("Failed to save state", e);
  }
}

function schedule(stats, grade) {
  let { ease, interval, repetitions } = stats;
  const t0 = todayStart();

  // First review handling
  if (stats.new) {
    if (grade === 0) {
      return {
        ...stats,
        new: true,
        totalReviews: stats.totalReviews + 1,
        wrongStreak: stats.wrongStreak + 1,
        correctStreak: 0,
        lapses: stats.lapses + 1,
        lastReviewed: now(),
        nextDue: t0, // same day retry
      };
    }
    // First pass correct — seed an initial tiny interval
    repetitions = 1;
    interval = grade === 3 ? 3 : grade === 2 ? 1 : 0; // Easy: 3d, Good: 1d, Hard: 0 (same day)
    ease = Math.max(1.3, ease + (grade - 1) * 0.08); // small nudge
    const nd = t0 + daysToMs(interval);
    return {
      ...stats,
      new: false,
      repetitions,
      interval,
      ease,
      totalReviews: stats.totalReviews + 1,
      correctStreak: stats.correctStreak + 1,
      wrongStreak: 0,
      lastReviewed: now(),
      nextDue: nd,
    };
  }

  // Subsequent reviews (SM-2 lite)
  if (grade === 0) {
    // lapse
    return {
      ...stats,
      repetitions: 0,
      interval: 0,
      ease: Math.max(1.3, ease - 0.2),
      lapses: stats.lapses + 1,
      totalReviews: stats.totalReviews + 1,
      correctStreak: 0,
      wrongStreak: stats.wrongStreak + 1,
      lastReviewed: now(),
      nextDue: t0, // reintroduce today
    };
  }

  repetitions = repetitions + 1;
  if (repetitions === 1) {
    interval = 1;
  } else if (repetitions === 2) {
    interval = 3;
  } else {
    // SM-2 core: I(n) = I(n-1) * ease
    interval = Math.round(interval * ease);
  }

  // adjust by grade
  if (grade === 1) {
    // Hard
    ease = Math.max(1.3, ease - 0.08);
    interval = Math.max(1, Math.round(interval * 0.8));
  } else if (grade === 3) {
    // Easy
    ease = ease + 0.04;
    interval = Math.round(interval * 1.3);
  } else {
    // Good — slight positive nudge
    ease = ease + 0.02;
  }

  return {
    ...stats,
    repetitions,
    interval,
    ease,
    totalReviews: stats.totalReviews + 1,
    correctStreak: stats.correctStreak + 1,
    wrongStreak: 0,
    lastReviewed: now(),
    nextDue: t0 + daysToMs(interval),
  };
}

// Candidate scoring: lower score = higher priority
function cardPriorityScore(card) {
  const s = card.stats;
  const duePenalty = Math.max(0, todayStart() - s.nextDue); // overdue ms
  const overdueDays = msToDays(duePenalty);
  const base = s.new ? 3 : 0; // new cards later than due ones
  const errorWeight = s.lapses * 4 + (s.wrongStreak > 0 ? 2 : 0);
  const easePenalty = Math.max(0, Math.round((3.0 - s.ease) * 10));
  // Combine: overdue first, then errors, then ease, then newness
  return 1000 - overdueDays * 10 - errorWeight * 5 + easePenalty + base;
}

export default function App() {
  const [state, setState] = useState(() => loadState());
  const [activeDeckId, setActiveDeckId] = useState(null);
  const [mode, setMode] = useState("study"); // 'study' | 'edit' | 'import'
  const [showAnswer, setShowAnswer] = useState(false);
  const [filterTag, setFilterTag] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [gradeFlash, setGradeFlash] = useState("");

  useEffect(() => saveState(state), [state]);

  // Init default deck if none
  useEffect(() => {
    if (Object.keys(state.decks).length === 0) {
      const did = uid();
      setState((s) => ({
        ...s,
        decks: { [did]: { id: did, name: "Default", createdAt: now() } },
      }));
      setActiveDeckId(did);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const decks = state.decks;
  const cards = state.cards;
  const activeDeck = activeDeckId ? decks[activeDeckId] : null;

  const deckCards = useMemo(() => {
    const arr = Object.values(cards).filter((c) =>
      activeDeckId ? c.deckId === activeDeckId : true,
    );
    return arr;
  }, [cards, activeDeckId]);

  const tagSet = useMemo(() => {
    const t = new Set();
    deckCards.forEach((c) => (c.tags || []).forEach((x) => t.add(x)));
    return Array.from(t).sort();
  }, [deckCards]);

  const filteredForStudy = useMemo(() => {
    let arr = deckCards;
    if (filterTag) arr = arr.filter((c) => (c.tags || []).includes(filterTag));
    // Due first (nextDue <= today), then priority score
    const due = arr.filter((c) => c.stats.nextDue <= todayStart());
    const later = arr.filter((c) => c.stats.nextDue > todayStart());
    due.sort((a, b) => cardPriorityScore(a) - cardPriorityScore(b));
    later.sort((a, b) => cardPriorityScore(a) - cardPriorityScore(b));
    return [...due, ...later];
  }, [deckCards, filterTag]);

  const studyCard = filteredForStudy[0];

  // ---- Deck ops ----
  function createDeck(name) {
    const id = uid();
    setState((s) => ({
      ...s,
      decks: {
        ...s.decks,
        [id]: { id, name: name || "New Deck", createdAt: now() },
      },
    }));
    setActiveDeckId(id);
  }

  function renameDeck(id, name) {
    setState((s) => ({
      ...s,
      decks: { ...s.decks, [id]: { ...s.decks[id], name } },
    }));
  }

  function deleteDeck(id) {
    const newDecks = { ...state.decks };
    delete newDecks[id];
    const newCards = { ...state.cards };
    for (const cid of Object.keys(newCards)) {
      if (newCards[cid].deckId === id) delete newCards[cid];
    }
    setState((s) => ({ ...s, decks: newDecks, cards: newCards }));
    if (activeDeckId === id) setActiveDeckId(null);
  }

  // ---- Card ops ----
  function addCard(deckId, payload) {
    const id = uid();
    const card = {
      id,
      deckId,
      question: payload.question || "",
      answer: payload.answer || "",
      explanation: payload.explanation || "",
      hints: payload.hints || [],
      tags: payload.tags || [],
      stats: defaultCardStats(),
    };
    setState((s) => ({ ...s, cards: { ...s.cards, [id]: card } }));
  }

  function updateCard(cardId, patch) {
    setState((s) => ({
      ...s,
      cards: { ...s.cards, [cardId]: { ...s.cards[cardId], ...patch } },
    }));
  }

  function deleteCard(cardId) {
    const nc = { ...state.cards };
    delete nc[cardId];
    setState((s) => ({ ...s, cards: nc }));
  }

  // ---- Review ops ----
  function grade(card, g) {
    const newStats = schedule(card.stats, g);
    setState((s) => ({
      ...s,
      cards: {
        ...s.cards,
        [card.id]: { ...s.cards[card.id], stats: newStats },
      },
    }));
    setShowAnswer(false);
    setGradeFlash(
      g === 0 ? "Again" : g === 1 ? "Hard" : g === 2 ? "Good" : "Easy",
    );
    setTimeout(() => setGradeFlash(""), 600);
  }

  // ---- Import / Export ----
  function exportJSON(scope = "all") {
    let data;
    if (scope === "deck" && activeDeckId) {
      const deck = state.decks[activeDeckId];
      const cards = Object.values(state.cards).filter(
        (c) => c.deckId === activeDeckId,
      );
      data = {
        decks: { [deck.id]: deck },
        cards: Object.fromEntries(cards.map((c) => [c.id, c])),
        meta: { exportedAt: now(), version: 1 },
      };
    } else {
      data = state;
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download =
      scope === "deck"
        ? `anki_plus_deck_${activeDeck?.name || "deck"}.json`
        : "anki_plus_all.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  function importJSON(text, mode = "merge") {
    // mode: 'merge' | 'replace'
    try {
      const incoming = JSON.parse(text);
      if (mode === "replace") {
        setState({
          ...DEFAULT_STATE,
          ...incoming,
          meta: { ...incoming.meta, importedAt: now() },
        });
        return;
      }
      // merge
      setState((s) => ({
        decks: { ...s.decks, ...(incoming.decks || {}) },
        cards: { ...s.cards, ...(incoming.cards || {}) },
        meta: { ...s.meta, importedAt: now() },
      }));
    } catch (e) {
      alert("Import failed: " + e.message);
    }
  }

  // ---- Stats ----
  const stats = useMemo(() => {
    const all = deckCards;
    const due = all.filter((c) => c.stats.nextDue <= todayStart()).length;
    const newCount = all.filter((c) => c.stats.new).length;
    const lapses = all.reduce((acc, c) => acc + c.stats.lapses, 0);
    const total = all.length;
    return { total, due, newCount, lapses };
  }, [deckCards]);

  // ---- UI Components ----
  function Header() {
    return (
      <div className="w-full flex items-center justify-between p-4 bg-gray-900 text-white rounded-2xl shadow">
        <div className="flex items-center gap-3">
          <span className="text-xl font-bold">Anki+</span>
          <span className="text-sm opacity-80">Local • JSON • Smart</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            className={`px-3 py-1 rounded-xl ${mode === "study" ? "bg-white text-gray-900" : "bg-gray-700"}`}
            onClick={() => setMode("study")}
          >
            Study
          </button>
          <button
            className={`px-3 py-1 rounded-xl ${mode === "edit" ? "bg-white text-gray-900" : "bg-gray-700"}`}
            onClick={() => setMode("edit")}
          >
            Edit
          </button>
          <button
            className={`px-3 py-1 rounded-xl ${mode === "import" ? "bg-white text-gray-900" : "bg-gray-700"}`}
            onClick={() => setMode("import")}
          >
            Import/Export
          </button>
        </div>
      </div>
    );
  }

  function Sidebar() {
    const [newDeckName, setNewDeckName] = useState("");
    const [editId, setEditId] = useState(null);
    const [editName, setEditName] = useState("");

    useEffect(() => {
      if (activeDeckId && editId === null) {
        setEditName(decks[activeDeckId]?.name || "");
      }
    }, [activeDeckId]);

    return (
      <div className="w-full md:w-72 flex-shrink-0 bg-white rounded-2xl shadow p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-lg">Decks</h2>
          <button
            className="text-sm px-2 py-1 rounded-lg bg-gray-100"
            onClick={() => createDeck("New Deck")}
          >
            + New
          </button>
        </div>
        <div className="space-y-2 max-h-80 overflow-auto pr-1">
          {Object.values(decks).length === 0 && (
            <div className="text-sm text-gray-500">No decks yet</div>
          )}
          {Object.values(decks).map((d) => (
            <div
              key={d.id}
              className={`p-2 rounded-xl border flex items-center gap-2 justify-between ${activeDeckId === d.id ? "border-gray-900" : "border-gray-200"}`}
            >
              <button
                className="text-left flex-1"
                onClick={() => setActiveDeckId(d.id)}
              >
                <div className="font-medium">{d.name}</div>
                <div className="text-xs text-gray-500">
                  {new Date(d.createdAt).toLocaleDateString()}
                </div>
              </button>
              <button
                className="text-xs px-2 py-1 bg-gray-100 rounded-lg"
                onClick={() => {
                  setEditId(d.id);
                  setEditName(d.name);
                }}
              >
                Rename
              </button>
              <button
                className="text-xs px-2 py-1 bg-red-50 text-red-700 rounded-lg"
                onClick={() => deleteDeck(d.id)}
              >
                Del
              </button>
            </div>
          ))}
        </div>
        <div className="space-y-2">
          <input
            value={newDeckName}
            onChange={(e) => setNewDeckName(e.target.value)}
            placeholder="New deck name"
            className="w-full px-3 py-2 rounded-xl border"
          />
          <button
            className="w-full px-3 py-2 rounded-xl bg-gray-900 text-white"
            onClick={() => {
              if (!newDeckName.trim()) return;
              createDeck(newDeckName.trim());
              setNewDeckName("");
            }}
          >
            Create
          </button>
        </div>

        {editId && (
          <div className="space-y-2 border-t pt-3">
            <div className="text-sm font-medium">Rename deck</div>
            <input
              className="w-full px-3 py-2 rounded-xl border"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
            <div className="flex gap-2">
              <button
                className="px-3 py-2 rounded-xl bg-gray-900 text-white"
                onClick={() => {
                  renameDeck(editId, editName || "Deck");
                  setEditId(null);
                }}
              >
                Save
              </button>
              <button
                className="px-3 py-2 rounded-xl bg-gray-100"
                onClick={() => setEditId(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="border-t pt-4 space-y-2">
          <div className="text-sm text-gray-500">Filters</div>
          <select
            className="w-full px-3 py-2 rounded-xl border"
            value={filterTag}
            onChange={(e) => setFilterTag(e.target.value)}
          >
            <option value="">All tags</option>
            {tagSet.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <input
            className="w-full px-3 py-2 rounded-xl border"
            placeholder="Search in deck"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
          />
        </div>
      </div>
    );
  }

  function StudyPanel() {
    if (!studyCard) {
      return (
        <div className="flex-1 bg-white rounded-2xl shadow p-6 flex items-center justify-center text-gray-500">
          No cards to study here. Add some or clear filters.
        </div>
      );
    }
    const c = studyCard;
    const matchedSearch = (txt) =>
      searchQ
        ? (txt || "").toLowerCase().includes(searchQ.toLowerCase())
        : true;
    if (
      searchQ &&
      !(
        matchedSearch(c.question) ||
        matchedSearch(c.answer) ||
        matchedSearch(c.explanation)
      )
    ) {
      // Skip to next if search filtering
      return (
        <div className="flex-1 bg-white rounded-2xl shadow p-6 flex items-center justify-center text-gray-500">
          No cards match search right now.
        </div>
      );
    }

    return (
      <div className="flex-1 bg-white rounded-2xl shadow p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-sm text-gray-500">
            Due today: <b>{stats.due}</b> • New: <b>{stats.newCount}</b> • Total
            in deck: <b>{stats.total}</b>
          </div>
          <div
            className={`text-xs px-2 py-1 rounded-lg ${gradeFlash ? "bg-gray-900 text-white" : ""}`}
          >
            {gradeFlash}
          </div>
        </div>
        <div className="space-y-3">
          <div className="text-xs text-gray-500">
            Deck → {activeDeck?.name || "All"}{" "}
            {c.tags?.length ? `• #${c.tags.join(" #")}` : ""}
          </div>
          <div className="text-2xl font-semibold leading-relaxed">
            {c.question || <span className="text-gray-400">(no question)</span>}
          </div>
          {c.hints?.length > 0 && !showAnswer && (
            <details className="mt-2">
              <summary className="cursor-pointer text-sm text-gray-600">
                Hints ({c.hints.length})
              </summary>
              <ul className="list-disc pl-5 mt-1 text-sm text-gray-700 space-y-1">
                {c.hints.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
        {!showAnswer ? (
          <div className="pt-2">
            <button
              className="px-4 py-2 rounded-xl bg-gray-900 text-white"
              onClick={() => setShowAnswer(true)}
            >
              Show answer
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-gray-50">
              <div className="text-lg font-medium">Answer</div>
              <div className="mt-1 whitespace-pre-line">
                {c.answer || <span className="text-gray-400">(no answer)</span>}
              </div>
            </div>
            {c.explanation && (
              <div className="p-4 rounded-xl bg-amber-50">
                <div className="text-sm font-semibold">Explanation</div>
                <div className="mt-1 text-sm whitespace-pre-line">
                  {c.explanation}
                </div>
              </div>
            )}
            <div className="grid grid-cols-4 gap-2">
              <button
                className="px-3 py-2 rounded-xl bg-red-100 text-red-700"
                onClick={() => grade(c, 0)}
              >
                Again
              </button>
              <button
                className="px-3 py-2 rounded-xl bg-yellow-100 text-yellow-800"
                onClick={() => grade(c, 1)}
              >
                Hard
              </button>
              <button
                className="px-3 py-2 rounded-xl bg-green-100 text-green-800"
                onClick={() => grade(c, 2)}
              >
                Good
              </button>
              <button
                className="px-3 py-2 rounded-xl bg-blue-100 text-blue-800"
                onClick={() => grade(c, 3)}
              >
                Easy
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  function EditorPanel() {
    const [form, setForm] = useState({
      question: "",
      answer: "",
      explanation: "",
      hints: "",
      tags: "",
    });

    const cardsList = useMemo(() => {
      let arr = deckCards;
      if (filterTag)
        arr = arr.filter((c) => (c.tags || []).includes(filterTag));
      if (searchQ) {
        const q = searchQ.toLowerCase();
        arr = arr.filter(
          (c) =>
            (c.question || "").toLowerCase().includes(q) ||
            (c.answer || "").toLowerCase().includes(q) ||
            (c.explanation || "").toLowerCase().includes(q),
        );
      }
      return [...arr].sort((a, b) => a.stats.nextDue - b.stats.nextDue);
    }, [deckCards, filterTag, searchQ]);

    return (
      <div className="flex-1 bg-white rounded-2xl shadow p-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <h3 className="font-semibold text-lg">Add Card</h3>
            <div className="mt-3 space-y-3">
              <textarea
                className="w-full px-3 py-2 rounded-xl border h-24"
                placeholder="Question"
                value={form.question}
                onChange={(e) => setForm({ ...form, question: e.target.value })}
              />
              <textarea
                className="w-full px-3 py-2 rounded-xl border h-24"
                placeholder="Answer"
                value={form.answer}
                onChange={(e) => setForm({ ...form, answer: e.target.value })}
              />
              <textarea
                className="w-full px-3 py-2 rounded-xl border h-24"
                placeholder="Explanation (optional)"
                value={form.explanation}
                onChange={(e) =>
                  setForm({ ...form, explanation: e.target.value })
                }
              />
              <input
                className="w-full px-3 py-2 rounded-xl border"
                placeholder="Hints (comma-separated)"
                value={form.hints}
                onChange={(e) => setForm({ ...form, hints: e.target.value })}
              />
              <input
                className="w-full px-3 py-2 rounded-xl border"
                placeholder="Tags (comma-separated)"
                value={form.tags}
                onChange={(e) => setForm({ ...form, tags: e.target.value })}
              />
              <button
                className="w-full px-3 py-2 rounded-xl bg-gray-900 text-white"
                onClick={() => {
                  if (!activeDeckId) return alert("Select a deck first");
                  if (!form.question.trim() && !form.answer.trim())
                    return alert("Add question or answer");
                  addCard(activeDeckId, {
                    question: form.question.trim(),
                    answer: form.answer.trim(),
                    explanation: form.explanation.trim(),
                    hints: form.hints
                      .split(",")
                      .map((x) => x.trim())
                      .filter(Boolean),
                    tags: form.tags
                      .split(",")
                      .map((x) => x.trim())
                      .filter(Boolean),
                  });
                  setForm({
                    question: "",
                    answer: "",
                    explanation: "",
                    hints: "",
                    tags: "",
                  });
                }}
              >
                Add to {activeDeck?.name || "(no deck)"}
              </button>
            </div>
          </div>

          <div>
            <h3 className="font-semibold text-lg">Cards in Deck</h3>
            <div className="text-sm text-gray-500">Sorted by next due</div>
            <div className="mt-3 space-y-3 max-h-[520px] overflow-auto pr-1">
              {cardsList.length === 0 && (
                <div className="text-gray-500">No cards yet.</div>
              )}
              {cardsList.map((c) => (
                <CardRow
                  key={c.id}
                  card={c}
                  onUpdate={updateCard}
                  onDelete={deleteCard}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  function CardRow({ card, onUpdate, onDelete }) {
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState(card.question);
    const [a, setA] = useState(card.answer);
    const [ex, setEx] = useState(card.explanation || "");
    const [tags, setTags] = useState((card.tags || []).join(", "));
    const [hints, setHints] = useState((card.hints || []).join(", "));

    return (
      <div className="border rounded-xl p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1">
            <div className="font-medium truncate">
              {card.question || (
                <span className="text-gray-400">(no question)</span>
              )}
            </div>
            <div className="text-xs text-gray-500">
              Due: {new Date(card.stats.nextDue).toLocaleDateString()} • Ease{" "}
              {card.stats.ease.toFixed(2)} • Int {card.stats.interval}d • Lapses{" "}
              {card.stats.lapses}
            </div>
          </div>
          <button
            className="text-sm px-2 py-1 bg-gray-100 rounded-lg"
            onClick={() => setOpen(!open)}
          >
            {open ? "Close" : "Edit"}
          </button>
          <button
            className="text-sm px-2 py-1 bg-red-50 text-red-700 rounded-lg"
            onClick={() => onDelete(card.id)}
          >
            Delete
          </button>
        </div>
        {open && (
          <div className="mt-3 grid grid-cols-1 gap-2">
            <textarea
              className="w-full px-3 py-2 rounded-xl border h-20"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <textarea
              className="w-full px-3 py-2 rounded-xl border h-20"
              value={a}
              onChange={(e) => setA(e.target.value)}
            />
            <textarea
              className="w-full px-3 py-2 rounded-xl border h-20"
              placeholder="Explanation"
              value={ex}
              onChange={(e) => setEx(e.target.value)}
            />
            <input
              className="w-full px-3 py-2 rounded-xl border"
              placeholder="Tags (comma-separated)"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
            <input
              className="w-full px-3 py-2 rounded-xl border"
              placeholder="Hints (comma-separated)"
              value={hints}
              onChange={(e) => setHints(e.target.value)}
            />
            <div className="flex gap-2">
              <button
                className="px-3 py-2 rounded-xl bg-gray-900 text-white"
                onClick={() => {
                  onUpdate(card.id, {
                    question: q,
                    answer: a,
                    explanation: ex,
                    tags: tags
                      .split(",")
                      .map((x) => x.trim())
                      .filter(Boolean),
                    hints: hints
                      .split(",")
                      .map((x) => x.trim())
                      .filter(Boolean),
                  });
                  setOpen(false);
                }}
              >
                Save
              </button>
              <button
                className="px-3 py-2 rounded-xl bg-gray-100"
                onClick={() => setOpen(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  function ImportExportPanel() {
    const [text, setText] = useState("");
    const [testLog, setTestLog] = useState([]);
    const fileRef = useRef(null);

    function onFile(e) {
      const f = e.target.files?.[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => setText(String(r.result || ""));
      r.readAsText(f);
    }

    function runSelfTests() {
      const logs = [];
      const clone = (o) => JSON.parse(JSON.stringify(o));
      const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

      // Test 1: First Good on new card
      let s1 = defaultCardStats();
      let r1 = schedule(clone(s1), 2);
      logs.push(
        !r1.new && r1.repetitions === 1 && r1.interval === 1
          ? "✅ New→Good seeds 1 day"
          : "❌ New→Good should set interval 1 day",
      );

      // Test 2: Next Good increases to 3 days
      let r2 = schedule(clone({ ...r1, new: false }), 2);
      logs.push(
        r2.repetitions === 2 && r2.interval === 3
          ? "✅ 2nd Good → 3 days"
          : "❌ 2nd Good should set interval 3 days",
      );

      // Test 3: Lapse resets
      let r3 = schedule(clone({ ...r2, new: false }), 0);
      logs.push(
        r3.repetitions === 0 && r3.interval === 0 && r3.nextDue <= todayStart()
          ? "✅ Lapse resets reps & interval, due today"
          : "❌ Lapse did not reset as expected",
      );

      // Test 4: Priority — overdue first
      const baseCard = {
        id: "x",
        deckId: "d",
        question: "q",
        answer: "a",
        tags: [],
        hints: [],
        stats: defaultCardStats(),
      };
      const over = clone(baseCard);
      over.stats.nextDue = todayStart() - daysToMs(3);
      const later = clone(baseCard);
      later.stats.nextDue = todayStart() + daysToMs(3);
      const pOver = cardPriorityScore(over);
      const pLater = cardPriorityScore(later);
      logs.push(
        pOver < pLater
          ? "✅ Overdue prioritized over later"
          : "❌ Overdue should be prioritized",
      );

      setTestLog(logs);
    }

    return (
      <div className="flex-1 bg-white rounded-2xl shadow p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            className="px-3 py-2 rounded-xl bg-gray-900 text-white"
            onClick={() => exportJSON("all")}
          >
            Export All
          </button>
          <button
            className="px-3 py-2 rounded-xl bg-gray-900 text-white"
            onClick={() => exportJSON("deck")}
            disabled={!activeDeckId}
          >
            Export Current Deck
          </button>
          <input
            type="file"
            accept="application/json"
            ref={fileRef}
            onChange={onFile}
            className="hidden"
          />
          <button
            className="px-3 py-2 rounded-xl bg-gray-100"
            onClick={() => fileRef.current?.click()}
          >
            Load JSON file…
          </button>
          <button
            className="px-3 py-2 rounded-xl bg-indigo-600 text-white"
            onClick={runSelfTests}
          >
            Run Self‑Test
          </button>
        </div>
        <textarea
          className="w-full h-64 px-3 py-2 rounded-xl border"
          placeholder="Paste JSON here…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="flex gap-2">
          <button
            className="px-3 py-2 rounded-xl bg-emerald-600 text-white"
            onClick={() => importJSON(text, "merge")}
          >
            Import (Merge)
          </button>
          <button
            className="px-3 py-2 rounded-xl bg-amber-600 text-white"
            onClick={() => importJSON(text, "replace")}
          >
            Import (Replace ALL)
          </button>
        </div>
        <div className="text-sm text-gray-500">
          <code>
            JSON format: {"{"} decks: Record&lt;id, {"{"}id,name,createdAt{"}"}{" "}
            {"}"} , cards: Record&lt;id, Card&gt; {"}"}.
          </code>
          <div>You can edit offline and import to merge or replace.</div>
        </div>
        {testLog.length > 0 && (
          <details open className="mt-2">
            <summary className="cursor-pointer text-sm font-medium">
              Self‑Test Results
            </summary>
            <ul className="list-disc pl-5 text-sm mt-1 space-y-1">
              {testLog.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-100 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-4">
        <Header />
        <div className="flex flex-col md:flex-row gap-4">
          <Sidebar />
          {mode === "study" && <StudyPanel />}
          {mode === "edit" && <EditorPanel />}
          {mode === "import" && <ImportExportPanel />}
        </div>
      </div>
    </div>
  );
}
