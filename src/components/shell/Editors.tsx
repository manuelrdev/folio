import { Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { OP_LABEL, RULE_FIELDS, matchScope } from "../../lib/scopes";
import type { ScopeRule, ScopeRules } from "../../lib/types";
import { useLibrary } from "../../store/library";
import { useRouter } from "../../store/router";
import { useUI } from "../../store/ui";
import { ICON_NAMES, Icon } from "../common/Icon";
import { Modal } from "../common/ui";

const input = "w-full rounded-lg border border-line bg-black/25 px-3 py-2 text-sm outline-none focus:border-[color-mix(in_srgb,var(--theme-accent)_60%,transparent)]";

export function ScopeEditor() {
  const { open, scope } = useUI((s) => s.scopeEditor);
  const close = useUI((s) => s.closeScopeEditor);
  const books = useLibrary((s) => s.books);
  const refresh = useLibrary((s) => s.refreshScopes);
  const go = useRouter((s) => s.go);
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("sparkles");
  const [rules, setRules] = useState<ScopeRules>({ match: "all", rules: [] });

  useEffect(() => {
    if (!open) return;
    setName(scope?.name ?? "");
    setIcon(scope?.icon ?? "sparkles");
    setRules(scope?.rules ?? { match: "all", rules: [{ field: "status", op: "is", value: "unread" }] });
  }, [open, scope]);

  const matches = books.filter((b) => matchScope(b, rules)).length;
  const update = (i: number, patch: Partial<ScopeRule>) =>
    setRules((r) => ({ ...r, rules: r.rules.map((x, k) => (k === i ? { ...x, ...patch } : x)) }));

  const save = async () => {
    if (!name.trim()) return;
    const id = await api.saveScope(scope?.id ?? null, name.trim(), icon, rules);
    await refresh();
    close();
    go({ name: "scope", id });
  };
  const remove = async () => {
    if (!scope) return;
    await api.deleteScope(scope.id);
    await refresh();
    close();
    go({ name: "dashboard" });
  };

  return (
    <Modal open={open} onClose={close} width="max-w-xl" title={scope ? "Edit Smart Scope" : "New Smart Scope"}>
      <div className="space-y-4">
        <div className="flex gap-2">
          <input className={input} placeholder="Name, e.g. “Unread Sci-Fi”" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ICON_NAMES.map((n) => (
            <button key={n} onClick={() => setIcon(n)}
              className={`rounded-lg p-2 ${icon === n ? "bg-[color-mix(in_srgb,var(--theme-accent)_20%,transparent)] text-accent" : "text-ink-soft hover:bg-white/10"}`}>
              <Icon name={n} size={15} />
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-sm text-ink-soft">
          Match
          <select className="rounded-md border border-line bg-black/30 px-2 py-1 text-ink" value={rules.match}
            onChange={(e) => setRules({ ...rules, match: e.target.value as "all" | "any" })}>
            <option value="all">all</option>
            <option value="any">any</option>
          </select>
          of these rules
        </div>
        <div className="space-y-2">
          {rules.rules.map((r, i) => {
            const field = RULE_FIELDS.find((f) => f.value === r.field)!;
            return (
              <div key={i} className="flex items-center gap-2">
                <select className="rounded-md border border-line bg-black/30 px-2 py-2 text-sm" value={r.field}
                  onChange={(e) => {
                    const f = RULE_FIELDS.find((x) => x.value === e.target.value)!;
                    update(i, { field: f.value, op: f.ops[0] });
                  }}>
                  {RULE_FIELDS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
                <select className="rounded-md border border-line bg-black/30 px-2 py-2 text-sm" value={r.op}
                  onChange={(e) => update(i, { op: e.target.value as ScopeRule["op"] })}>
                  {field.ops.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
                </select>
                {r.field === "status" ? (
                  <select className={input} value={r.value} onChange={(e) => update(i, { value: e.target.value })}>
                    {["unread", "reading", "rereading", "completed"].map((s) => <option key={s}>{s}</option>)}
                  </select>
                ) : r.field === "format" ? (
                  <select className={input} value={r.value} onChange={(e) => update(i, { value: e.target.value })}>
                    {["audio", "book", "comic", "epub", "pdf", "mobi", "azw3", "fb2", "cbz", "cbr", "cb7", "m4b", "mp3"].map((s) => <option key={s}>{s}</option>)}
                  </select>
                ) : (
                  <input className={input} value={r.value} onChange={(e) => update(i, { value: e.target.value })} />
                )}
                <button onClick={() => setRules({ ...rules, rules: rules.rules.filter((_, k) => k !== i) })} className="rounded p-2 text-ink-faint hover:bg-white/10 hover:text-ink">
                  <X size={14} />
                </button>
              </div>
            );
          })}
          <button onClick={() => setRules({ ...rules, rules: [...rules.rules, { field: "genre", op: "contains", value: "" }] })}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-accent hover:bg-white/5">
            <Plus size={14} /> Add rule
          </button>
        </div>
        <div className="flex items-center justify-between border-t border-line pt-4">
          <span className="text-sm text-ink-soft">{matches} matching item{matches === 1 ? "" : "s"}</span>
          <div className="flex gap-2">
            {scope && (
              <button onClick={remove} className="btn-ghost flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-rose-300"><Trash2 size={14} />Delete</button>
            )}
            <button onClick={close} className="btn-ghost rounded-xl px-4 py-2 text-sm">Cancel</button>
            <button onClick={save} className="btn-accent rounded-xl px-4 py-2 text-sm font-semibold">Save</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function CollectionEditor() {
  const { open, collection } = useUI((s) => s.collectionEditor);
  const close = useUI((s) => s.closeCollectionEditor);
  const refresh = useLibrary((s) => s.refreshCollections);
  const go = useRouter((s) => s.go);
  const [name, setName] = useState("");
  useEffect(() => {
    if (open) setName(collection?.name ?? "");
  }, [open, collection]);
  const save = async () => {
    if (!name.trim()) return;
    if (collection) await api.renameCollection(collection.id, name.trim());
    const id = collection?.id ?? (await api.createCollection(name.trim()));
    await refresh();
    close();
    go({ name: "collection", id });
  };
  const remove = async () => {
    if (!collection) return;
    await api.deleteCollection(collection.id);
    await refresh();
    close();
    go({ name: "dashboard" });
  };
  return (
    <Modal open={open} onClose={close} width="max-w-sm" title={collection ? "Rename Collection" : "New Collection"}>
      <input className={input} autoFocus value={name} placeholder="Collection name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
      <div className="mt-5 flex justify-end gap-2">
        {collection && <button onClick={remove} className="btn-ghost mr-auto rounded-xl px-3 py-2 text-sm text-rose-300">Delete</button>}
        <button onClick={close} className="btn-ghost rounded-xl px-4 py-2 text-sm">Cancel</button>
        <button onClick={save} className="btn-accent rounded-xl px-4 py-2 text-sm font-semibold">Save</button>
      </div>
    </Modal>
  );
}

export function CollectionPicker({ open, onClose, bookId, memberOf, onChange }: {
  open: boolean; onClose: () => void; bookId: number; memberOf: number[]; onChange: () => void;
}) {
  const collections = useLibrary((s) => s.collections);
  const refresh = useLibrary((s) => s.refreshCollections);
  const [name, setName] = useState("");
  const toggle = async (cid: number, member: boolean) => {
    await api.setInCollection(cid, bookId, member);
    await refresh();
    onChange();
  };
  const create = async () => {
    if (!name.trim()) return;
    const id = await api.createCollection(name.trim());
    await api.setInCollection(id, bookId, true);
    setName("");
    await refresh();
    onChange();
  };
  return (
    <Modal open={open} onClose={onClose} width="max-w-sm" title="Add to Collection">
      <div className="max-h-72 space-y-1 overflow-y-auto">
        {collections.map((c) => {
          const member = memberOf.includes(c.id);
          return (
            <label key={c.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-white/5">
              <input type="checkbox" checked={member} onChange={() => toggle(c.id, !member)} className="accent-[var(--theme-accent)]" />
              <span className="flex-1 text-sm">{c.name}</span>
              <span className="text-xs text-ink-faint">{c.bookIds.length}</span>
            </label>
          );
        })}
        {!collections.length && <div className="py-3 text-sm text-ink-faint">No collections yet.</div>}
      </div>
      <div className="mt-4 flex gap-2">
        <input className={input} placeholder="New collection…" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} />
        <button onClick={create} className="btn-accent rounded-lg px-3 text-sm font-semibold"><Plus size={16} /></button>
      </div>
    </Modal>
  );
}
