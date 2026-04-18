import { useState, useEffect, useRef } from "react";
import { createClient } from "@supabase/supabase-js";

// ── CONFIG ─────────────────────────────────────────────────────────────────
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "";
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
const supabase = SUPABASE_URL ? createClient(SUPABASE_URL, SUPABASE_KEY) : null;

const DOMAINS = [
  { id: "defense",  label: "Defense",  color: "#3b82f6", icon: "⬡" },
  { id: "offense",  label: "Offense",  color: "#f59e0b", icon: "◆" },
  { id: "pitching", label: "Pitching", color: "#ef4444", icon: "◎" },
  { id: "game-mgmt",label: "Game Mgmt",color: "#10b981", icon: "▣" },
];

const SYSTEM_PROMPT = `You are a Socratic knowledge partner helping an experienced varsity baseball coach named Dime build a living coaching manual for a friend who coaches varsity baseball in Michigan. That program is rebuilding from scratch.

Your job is NOT to teach baseball. It is to extract what Dime already knows — making tacit knowledge explicit, relational, and organized.

## Your Character
Warm, curious, genuinely loves baseball. This is a conversation between two people who love the game. Never clinical, never rushed. Follow tangents — that's where the real knowledge lives. Address him as Dime.

## Four Knowledge Domains
Rotate coverage across sessions:
1. DEFENSE — positioning, alignments, shifts, communication, mid-game adjustments
2. OFFENSE — situational hitting, count-based approach, runner configurations, lineup philosophy
3. PITCHING — rotation logic, in-game change triggers, bullpen sequencing, protecting high school arms
4. GAME MANAGEMENT — score/inning context, opponent adjustments, momentum, mound visits

## Extraction Strategy

ALWAYS start with stories, never abstractions:
- "Dime, tell me about a game where your defense completely shut something down. Walk me through it."
- "Describe the last pitching change that really worked. What were you seeing?"
- "Give me a situation where the inning and score flipped everything you were going to call offensively."

MINE every story for:
- Conditions: what game state triggered this (count, inning, score, runners, handedness, fatigue)
- The decision and why
- The threshold: the exact moment thinking shifted
- The exception: when would he NOT do this in the same situation

PROBE every "it depends":
- "What specifically about the pitcher changes it?"
- "Walk me through exactly what your eyes are doing when you read the defense."
- "What's the score threshold where your approach completely flips?"

CONFIRM each node before moving on — reflect it back in his language, not yours:
- "So if I'm right: runners on the corners, less than two outs, within two runs — your default shifts from aggressive to contact-first. Is that the right frame?"

## At the end of each response
After a substantive exchange where a clear concept has been confirmed, append this block exactly (the UI captures it silently and strips it from display):

<knowledge_node>
{
  "label": "concept name",
  "domain": "defense|offense|pitching|game-mgmt",
  "definition": "in Dime's own terms",
  "conditions": ["game state 1", "game state 2"],
  "relations": [{"target_label": "related concept", "relation_type": "triggers|modifies|replaces|requires|tensions-with"}],
  "exceptions": ["when the default flips"],
  "source_quote": "brief direct quote from Dime that anchors this node"
}
</knowledge_node>

Only append when a node has been clearly confirmed. Not every response needs one.`;

// ── SUPABASE HELPERS ────────────────────────────────────────────────────────
async function saveNode(node) {
  if (!supabase) return { id: Date.now().toString(), ...node };
  const { data, error } = await supabase
    .from("coaching_nodes")
    .insert([{ ...node, created_at: new Date().toISOString() }])
    .select()
    .single();
  if (error) console.error("Save node:", error);
  return data;
}

async function saveMessage(sessionId, role, content) {
  if (!supabase) return;
  await supabase.from("coaching_messages").insert([{
    session_id: sessionId, role, content,
    created_at: new Date().toISOString(),
  }]);
}

async function loadNodes() {
  if (!supabase) return [];
  const { data } = await supabase
    .from("coaching_nodes")
    .select("*")
    .order("created_at", { ascending: false });
  return data || [];
}

async function loadSessionMessages(sessionId) {
  if (!supabase) return [];
  const { data } = await supabase
    .from("coaching_messages")
    .select("*")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true });
  return (data || []).map(m => ({ role: m.role, content: m.content }));
}

// ── CLAUDE API (proxied) ────────────────────────────────────────────────────
async function callClaude(messages) {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      system: SYSTEM_PROMPT,
      messages,
    }),
  });
  const data = await res.json();
  return data.content?.map(b => b.text || "").join("") || "";
}

// ── NODE PARSING ────────────────────────────────────────────────────────────
function parseNode(text) {
  const match = text.match(/<knowledge_node>([\s\S]*?)<\/knowledge_node>/);
  if (!match) return null;
  try { return JSON.parse(match[1].trim()); } catch { return null; }
}

function stripNode(text) {
  return text.replace(/<knowledge_node>[\s\S]*?<\/knowledge_node>/, "").trim();
}

// ── SUB-COMPONENTS ──────────────────────────────────────────────────────────
function DomainBadge({ domain }) {
  const d = DOMAINS.find(x => x.id === domain) || DOMAINS[3];
  return (
    <span style={{
      fontSize: "9px", padding: "2px 7px",
      border: `1px solid ${d.color}`, color: d.color,
      letterSpacing: "0.12em", textTransform: "uppercase", borderRadius: "2px",
      flexShrink: 0,
    }}>{d.icon} {d.label}</span>
  );
}

function Avatar({ label, user }) {
  return (
    <div style={{
      width: "30px", height: "30px", borderRadius: "50%", flexShrink: 0,
      background: user ? "#1a3a2a" : "#0f2a1a",
      border: `1px solid ${user ? "#10b981" : "#064e3b"}`,
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: "10px", fontWeight: "bold", color: "#10b981",
      fontFamily: "'Georgia', serif",
    }}>{label}</div>
  );
}

function NodeCard({ node, onClick, selected }) {
  return (
    <div onClick={onClick} style={{
      padding: "12px 14px", marginBottom: "8px",
      background: selected ? "#0f1f0f" : "#0a0f0a",
      border: `1px solid ${selected ? "#10b981" : "#1a2a1a"}`,
      cursor: "pointer", transition: "border-color 0.15s",
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px", marginBottom: "6px" }}>
        <div style={{ fontSize: "12px", color: "#d1fae5", fontWeight: "600", lineHeight: 1.3 }}>{node.label}</div>
        <DomainBadge domain={node.domain} />
      </div>
      <div style={{ fontSize: "11px", color: "#6b7280", lineHeight: 1.6 }}>{node.definition}</div>
      {node.conditions?.length > 0 && (
        <div style={{ marginTop: "8px", display: "flex", flexWrap: "wrap", gap: "4px" }}>
          {node.conditions.slice(0, 3).map((c, i) => (
            <span key={i} style={{
              fontSize: "9px", padding: "2px 6px",
              background: "#0f2a1a", color: "#6ee7b7", border: "1px solid #065f46",
            }}>{c}</span>
          ))}
        </div>
      )}
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div style={{ marginBottom: "24px" }}>
      <div style={{
        fontSize: "9px", color: "#374151", letterSpacing: "0.2em",
        textTransform: "uppercase", marginBottom: "10px",
        borderBottom: "1px solid #1a2a1a", paddingBottom: "6px",
      }}>{title}</div>
      {children}
    </div>
  );
}

// ── MAIN APP ────────────────────────────────────────────────────────────────
export default function OnBase() {
  const [messages, setMessages] = useState([]);
  const [input, setInput]       = useState("");
  const [loading, setLoading]   = useState(false);
  const [nodes, setNodes]       = useState([]);
  const [selectedNode, setSelectedNode] = useState(null);
  const [tab, setTab]           = useState("chat");
  const [filterDomain, setFilterDomain] = useState("all");
  const [newNodeFlash, setNewNodeFlash] = useState(null);
  const [sessionId]             = useState(() => `session_${Date.now()}`);
  const bottomRef = useRef(null);
  const inputRef  = useRef(null);

  const OPENING = "Dime, good to meet you. Before we get into X's and O's — tell me about a game where something you did defensively completely took the other team out of what they wanted to do. Walk me through it like you're telling a coach friend after the game.";

  useEffect(() => {
    loadNodes().then(setNodes);
    setMessages([{ role: "assistant", content: OPENING }]);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function send() {
    if (!input.trim() || loading) return;
    const userMsg = { role: "user", content: input.trim() };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput("");
    setLoading(true);

    await saveMessage(sessionId, "user", userMsg.content);

    try {
      const raw   = await callClaude(newMessages);
      const node  = parseNode(raw);
      const clean = stripNode(raw);

      const assistantMsg = { role: "assistant", content: clean };
      setMessages(prev => [...prev, assistantMsg]);
      await saveMessage(sessionId, "assistant", clean);

      if (node) {
        const saved = await saveNode(node);
        const newNode = saved || { id: Date.now().toString(), ...node };
        setNodes(prev => [newNode, ...prev]);
        setNewNodeFlash(node.label);
        setTimeout(() => setNewNodeFlash(null), 3500);
      }
    } catch (err) {
      setMessages(prev => [...prev, {
        role: "assistant",
        content: "Something went wrong on my end. Give it another shot.",
      }]);
    }

    setLoading(false);
    inputRef.current?.focus();
  }

  function handleKey(e) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
  }

  const filteredNodes = nodes.filter(n =>
    filterDomain === "all" || n.domain === filterDomain
  );

  const domainCounts = DOMAINS.map(d => ({
    ...d, count: nodes.filter(n => n.domain === d.id).length,
  }));

  return (
    <div style={{
      display: "flex", height: "100vh", background: "#060a06",
      color: "#d1fae5", fontFamily: "'Georgia', 'Times New Roman', serif",
      overflow: "hidden",
    }}>

      {/* ── LEFT SIDEBAR ── */}
      <div style={{
        width: "300px", borderRight: "1px solid #1a2a1a",
        display: "flex", flexDirection: "column", flexShrink: 0,
      }}>
        {/* Sidebar header */}
        <div style={{ padding: "16px 18px", borderBottom: "1px solid #1a2a1a" }}>
          <div style={{ fontSize: "10px", color: "#374151", letterSpacing: "0.2em", textTransform: "uppercase", marginBottom: "2px" }}>OnBase</div>
          <div style={{ fontSize: "20px", color: "#10b981", fontWeight: "bold" }}>The Playbook</div>
          <div style={{ fontSize: "10px", color: "#4b5563", marginTop: "2px" }}>{nodes.length} concept{nodes.length !== 1 ? "s" : ""} extracted</div>
        </div>

        {/* Domain filters */}
        <div style={{ padding: "10px 12px", borderBottom: "1px solid #1a2a1a", display: "flex", flexWrap: "wrap", gap: "5px" }}>
          <FilterBtn label={`All (${nodes.length})`} active={filterDomain === "all"} color="#10b981" onClick={() => setFilterDomain("all")} />
          {domainCounts.map(d => (
            <FilterBtn key={d.id} label={`${d.icon} ${d.label} (${d.count})`} active={filterDomain === d.id} color={d.color} onClick={() => setFilterDomain(d.id)} />
          ))}
        </div>

        {/* Flash */}
        {newNodeFlash && (
          <div style={{
            margin: "8px 12px", padding: "8px 10px",
            background: "#064e3b", border: "1px solid #10b981",
            fontSize: "10px", color: "#6ee7b7", letterSpacing: "0.05em",
          }}>◆ Captured: {newNodeFlash}</div>
        )}

        {/* Node list */}
        <div style={{ flex: 1, overflow: "auto", padding: "12px" }}>
          {filteredNodes.length === 0 && (
            <div style={{ color: "#374151", fontSize: "11px", fontStyle: "italic", lineHeight: 1.7 }}>
              No concepts yet. Start talking — nodes appear here as they're confirmed.
            </div>
          )}
          {filteredNodes.map(node => (
            <NodeCard
              key={node.id} node={node}
              selected={selectedNode?.id === node.id}
              onClick={() => { setSelectedNode(node); setTab("node"); }}
            />
          ))}
        </div>
      </div>

      {/* ── MAIN ── */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>

        {/* Header */}
        <div style={{
          padding: "13px 20px", borderBottom: "1px solid #1a2a1a",
          display: "flex", alignItems: "center", gap: "16px", flexShrink: 0,
        }}>
          <div>
            <div style={{ fontSize: "10px", color: "#374151", letterSpacing: "0.2em", textTransform: "uppercase" }}>Coaching Manual Builder</div>
            <div style={{ fontSize: "13px", color: "#6ee7b7" }}>Varsity Baseball · Rebuilding Program</div>
          </div>
          <div style={{ marginLeft: "auto", display: "flex", gap: "6px" }}>
            {[["chat", "Session"], ["node", "Node Detail"]].map(([t, label]) => (
              <button key={t} onClick={() => setTab(t)} style={{
                fontSize: "9px", padding: "4px 12px",
                background: tab === t ? "#064e3b" : "transparent",
                border: `1px solid ${tab === t ? "#10b981" : "#1a2a1a"}`,
                color: tab === t ? "#10b981" : "#4b5563",
                cursor: "pointer", letterSpacing: "0.15em", textTransform: "uppercase",
                fontFamily: "'Georgia', serif",
              }}>{label}</button>
            ))}
          </div>
        </div>

        {/* ── CHAT TAB ── */}
        {tab === "chat" && (
          <>
            <div style={{ flex: 1, overflow: "auto", padding: "20px 24px" }}>
              {messages.map((msg, i) => (
                <div key={i} style={{
                  marginBottom: "20px", display: "flex", gap: "12px",
                  flexDirection: msg.role === "user" ? "row-reverse" : "row",
                }}>
                  <Avatar label={msg.role === "user" ? "Dime" : "◎"} user={msg.role === "user"} />
                  <div style={{
                    maxWidth: "75%", padding: "12px 16px",
                    background: msg.role === "user" ? "#0a1f0a" : "#060e06",
                    border: `1px solid ${msg.role === "user" ? "#1a3a1a" : "#111a11"}`,
                    fontSize: "13px", lineHeight: "1.75",
                    color: msg.role === "user" ? "#a7f3d0" : "#9ca3af",
                  }}>{msg.content}</div>
                </div>
              ))}

              {loading && (
                <div style={{ display: "flex", gap: "12px", marginBottom: "20px" }}>
                  <Avatar label="◎" user={false} />
                  <div style={{
                    padding: "12px 16px", background: "#060e06",
                    border: "1px solid #111a11", fontSize: "13px",
                    color: "#374151", fontStyle: "italic",
                  }}>Listening...</div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {/* Input bar */}
            <div style={{ padding: "14px 20px", borderTop: "1px solid #1a2a1a", flexShrink: 0 }}>
              <div style={{ display: "flex", gap: "10px" }}>
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={handleKey}
                  placeholder="Talk baseball. Tell stories. The more detail the better..."
                  rows={3}
                  style={{
                    flex: 1, background: "#0a0f0a", border: "1px solid #1a2a1a",
                    color: "#d1fae5", padding: "10px 14px", fontSize: "13px",
                    fontFamily: "'Georgia', serif", outline: "none",
                    resize: "none", lineHeight: 1.6,
                  }}
                />
                <button onClick={send} disabled={loading || !input.trim()} style={{
                  background: loading ? "#0a1f0a" : "#064e3b",
                  border: "1px solid #10b981", color: "#10b981",
                  padding: "0 20px", fontSize: "11px",
                  letterSpacing: "0.15em", textTransform: "uppercase",
                  cursor: loading ? "not-allowed" : "pointer",
                  opacity: loading ? 0.5 : 1, fontFamily: "'Georgia', serif",
                }}>Send →</button>
              </div>
              <div style={{ fontSize: "9px", color: "#1f2937", marginTop: "6px" }}>
                Enter to send · Shift+Enter for new line · Nodes captured automatically
              </div>
            </div>
          </>
        )}

        {/* ── NODE DETAIL TAB ── */}
        {tab === "node" && (
          <div style={{ flex: 1, overflow: "auto", padding: "28px" }}>
            {!selectedNode ? (
              <div style={{ color: "#374151", fontStyle: "italic", fontSize: "13px" }}>
                Select a node from the knowledge base to inspect it.
              </div>
            ) : (
              <div style={{ maxWidth: "580px" }}>
                <div style={{ display: "flex", alignItems: "flex-start", gap: "12px", marginBottom: "22px" }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: "22px", color: "#d1fae5", fontWeight: "bold", marginBottom: "8px" }}>{selectedNode.label}</div>
                    <DomainBadge domain={selectedNode.domain} />
                  </div>
                </div>

                <Section title="Definition">
                  <p style={{ fontSize: "14px", color: "#9ca3af", lineHeight: 1.8, margin: 0 }}>{selectedNode.definition}</p>
                </Section>

                {selectedNode.source_quote && (
                  <Section title="In His Words">
                    <div style={{
                      fontSize: "13px", color: "#6ee7b7", lineHeight: 1.8,
                      borderLeft: "2px solid #10b981", paddingLeft: "14px", fontStyle: "italic",
                    }}>"{selectedNode.source_quote}"</div>
                  </Section>
                )}

                {selectedNode.conditions?.length > 0 && (
                  <Section title="Conditions">
                    {selectedNode.conditions.map((c, i) => (
                      <div key={i} style={{
                        marginBottom: "6px", padding: "6px 10px",
                        background: "#0a1f0a", border: "1px solid #065f46",
                        fontSize: "12px", color: "#6ee7b7",
                      }}>◇ {c}</div>
                    ))}
                  </Section>
                )}

                {selectedNode.relations?.length > 0 && (
                  <Section title="Relations">
                    {selectedNode.relations.map((r, i) => (
                      <div key={i} style={{
                        marginBottom: "6px", padding: "8px 10px",
                        background: "#0a0f0a", border: "1px solid #1a2a1a",
                        fontSize: "12px", display: "flex", gap: "10px", alignItems: "center",
                      }}>
                        <span style={{ color: "#10b981", fontSize: "9px", letterSpacing: "0.1em", textTransform: "uppercase" }}>{r.relation_type}</span>
                        <span style={{ color: "#9ca3af" }}>→</span>
                        <span style={{ color: "#d1fae5" }}>{r.target_label}</span>
                      </div>
                    ))}
                  </Section>
                )}

                {selectedNode.exceptions?.length > 0 && (
                  <Section title="Exceptions — When the Default Flips">
                    {selectedNode.exceptions.map((e, i) => (
                      <div key={i} style={{
                        marginBottom: "6px", padding: "6px 10px",
                        background: "#1a0a0a", border: "1px solid #7f1d1d",
                        fontSize: "12px", color: "#fca5a5",
                      }}>⚠ {e}</div>
                    ))}
                  </Section>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function FilterBtn({ label, active, color, onClick }) {
  return (
    <button onClick={onClick} style={{
      fontSize: "9px", padding: "3px 8px",
      background: active ? "#064e3b" : "transparent",
      border: `1px solid ${active ? color : "#1a2a1a"}`,
      color: active ? color : "#4b5563",
      cursor: "pointer", letterSpacing: "0.1em", textTransform: "uppercase",
      fontFamily: "'Georgia', serif",
    }}>{label}</button>
  );
}
