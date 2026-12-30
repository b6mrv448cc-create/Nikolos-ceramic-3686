import { useCallback, useEffect, useMemo, useState } from "react";

/* Admin «Витрина» — controls which product is featured on the storefront homepage.
   Only the mode + chosen product id is saved (own table); the catalog is never modified. */

interface Card { id: number; name: string; price: string; tag: string; stock?: number; status?: string; img?: string }
interface ShowcaseState {
  settings: { mode: "auto" | "manual"; productId: number | null };
  source: "manual" | "auto" | "auto-fallback" | "none";
  current: Card | null;
  picked: Card | null;
  pickedProblem: string | null;
  candidates: Card[];
  availableCount: number;
}

function stockText(c: Card) {
  if (c.stock === undefined) return "в наличии";
  return c.stock === 1 ? "последний экземпляр" : `в наличии: ${c.stock}`;
}

export default function ShowcaseAdmin({ showToast }: { showToast: (m: string) => void }) {
  const [data, setData] = useState<ShowcaseState | null>(null);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"auto" | "manual">("auto");
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/showcase", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || "Не удалось загрузить витрину");
      setData(d);
      setMode(d.settings.mode);
      setPickedId(d.settings.productId);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить витрину");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const dirty = !!data && (mode !== data.settings.mode || (mode === "manual" && pickedId !== data.settings.productId));
  const canSave = dirty && !saving && (mode === "auto" || pickedId !== null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.candidates ?? []).filter(c => !q || c.name.toLowerCase().includes(q) || c.tag.toLowerCase().includes(q));
  }, [data, query]);

  async function save() {
    setSaving(true);
    try {
      const r = await fetch("/api/admin/showcase", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, productId: mode === "manual" ? pickedId : null }),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || "Не удалось сохранить");
      showToast("Витрина сохранена");
      await load();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Не удалось сохранить");
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm text-red-600 mb-4">{error}</p>
        <button onClick={load} className="px-5 py-2 border border-sand rounded-lg text-sm text-graphite-light hover:border-graphite transition-colors">Повторить</button>
      </div>
    );
  }
  if (!data) return <p className="text-graphite-light text-sm py-12 text-center">Загрузка...</p>;

  const cur = data.current;
  const sourceNote =
    data.source === "manual" ? "Выбрано вручную"
    : data.source === "auto" ? "Выбрано автоматически"
    : data.source === "auto-fallback" ? "Заменено автоматически"
    : "Нет доступных товаров";

  return (
    <div className="max-w-5xl">
      <h2 className="font-display text-[28px] text-graphite mb-1">Витрина главной страницы</h2>
      <p className="text-sm text-graphite-light mb-8 max-w-2xl leading-relaxed">
        Здесь выбирается товар в большом блоке на главной. На сайте всегда показываются актуальные название, цена, фото и наличие —
        товар из архива, черновик, закончившийся или тестовый туда не попадёт. Когда выбранный товар заканчивается, сайт сам подставляет следующий доступный.
      </p>

      {/* Live preview */}
      <div className="border border-sand bg-warm-white p-4 sm:p-5 mb-8">
        <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
          <span className="text-[11px] tracking-[0.15em] uppercase text-graphite-light">Сейчас на главной</span>
          <span className={`text-[11px] tracking-[0.1em] uppercase px-2 py-1 ${data.source === "auto-fallback" ? "bg-amber-100 text-amber-800" : data.source === "none" ? "bg-red-100 text-red-700" : "bg-sand text-graphite-light"}`}>{sourceNote}</span>
        </div>
        {cur ? (
          <div className="flex gap-4 items-center">
            {cur.img && <img src={cur.img} alt="" className="w-20 h-24 sm:w-24 sm:h-28 object-cover bg-sand shrink-0" />}
            <div className="min-w-0">
              <p className="font-display text-[20px] text-graphite leading-tight break-words">{cur.name}</p>
              <p className="text-sm text-graphite-light mt-1">{cur.price} · {stockText(cur)}</p>
              <a href={`/#product-${cur.id}`} target="_blank" rel="noopener noreferrer" className="text-xs text-accent border-b border-accent/40 mt-2 inline-block">Открыть на сайте</a>
            </div>
          </div>
        ) : (
          <p className="text-sm text-graphite-light">Все товары разобраны — на сайте показано аккуратное сообщение «Новая партия уже обжигается» со ссылками на WhatsApp и Telegram.</p>
        )}
        {data.source === "auto-fallback" && data.picked && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 mt-4">
            Выбранный вручную товар «{data.picked.name}» сейчас недоступен ({data.pickedProblem}). Чтобы на главной не было закончившегося товара,
            сайт автоматически показывает {cur ? `«${cur.name}»` : "запасной вариант"}. Когда товар снова появится в наличии, он вернётся на витрину.
          </p>
        )}
      </div>

      {/* Mode */}
      <div className="mb-6">
        <span className="text-[11px] tracking-[0.15em] uppercase text-graphite-light block mb-3">Режим</span>
        <div className="inline-flex border border-sand">
          {(["auto", "manual"] as const).map(m => (
            <button key={m} onClick={() => setMode(m)}
              className={`px-5 py-2.5 text-sm transition-colors ${mode === m ? "bg-graphite text-warm-white" : "bg-warm-white text-graphite-light hover:text-graphite"}`}>
              {m === "auto" ? "Автоматически" : "Вручную"}
            </button>
          ))}
        </div>
        <p className="text-sm text-graphite-light mt-3 max-w-2xl leading-relaxed">
          {mode === "auto"
            ? `Сайт сам берёт первый доступный товар из каталога (в том порядке, как они расположены на вкладке «Товары»). Сейчас доступно к покупке: ${data.availableCount}.`
            : "Выберите товар из списка доступных. Если он закончится или уйдёт в архив — сайт автоматически заменит его на первый доступный."}
        </p>
      </div>

      {/* Picker */}
      {mode === "manual" && (
        <div className="mb-8">
          <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
            <span className="text-[11px] tracking-[0.15em] uppercase text-graphite-light">Доступные товары ({data.candidates.length})</span>
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Поиск по названию"
              className="border border-sand bg-warm-white px-3 py-2 text-sm w-full sm:w-64 outline-none focus:border-graphite" />
          </div>
          {data.settings.mode === "manual" && data.pickedProblem && pickedId === data.settings.productId && (
            <p className="text-sm text-amber-800 mb-3">Ранее выбранный товар недоступен — выберите другой или оставьте автоматический режим.</p>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 max-h-[480px] overflow-y-auto pr-1">
            {filtered.map(c => (
              <button key={c.id} onClick={() => setPickedId(c.id)}
                className={`text-left border bg-warm-white transition-colors ${pickedId === c.id ? "border-graphite ring-1 ring-graphite" : "border-sand hover:border-graphite-light"}`}>
                <div className="aspect-[4/5] bg-sand overflow-hidden">{c.img && <img src={c.img} alt="" className="w-full h-full object-cover" loading="lazy" />}</div>
                <div className="p-2.5">
                  <p className="text-[13px] text-graphite leading-snug line-clamp-2">{c.name}</p>
                  <p className="text-xs text-graphite-light mt-1">{c.price}</p>
                </div>
              </button>
            ))}
            {filtered.length === 0 && <p className="col-span-full text-sm text-graphite-light py-6 text-center">Ничего не найдено</p>}
          </div>
        </div>
      )}

      <div className="flex items-center gap-4">
        <button onClick={save} disabled={!canSave}
          className={`px-6 py-2.5 text-sm transition-colors ${canSave ? "bg-graphite text-warm-white hover:bg-accent" : "bg-sand text-graphite-light cursor-not-allowed"}`}>
          {saving ? "Сохранение..." : "Сохранить"}
        </button>
        {dirty && <span className="text-xs text-graphite-light">Есть несохранённые изменения</span>}
      </div>
    </div>
  );
}
