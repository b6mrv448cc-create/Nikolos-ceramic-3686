import { useState, useEffect } from "react";

export interface Workshop {
  id: number;
  name: string;
  desc: string;
  price: number;
  priceIndividual?: number;
  priceCouple?: number;
  duration?: string;
  img?: string;
}

type Format = "group" | "individual" | "couple";

function generateOrderId() {
  return `WS-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

export default function WorkshopBookingModal({
  workshop,
  workshops,
  onClose,
}: {
  workshop: Workshop;
  workshops?: Workshop[];
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<Workshop>(workshop);
  const [format, setFormat] = useState<Format>("group");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [people, setPeople] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payNow, setPayNow] = useState(true);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);

  useEffect(() => {
    setFormat("group");
  }, [selected.id]);

  useEffect(() => {
    if (format === "couple") setPeople(2);
    else if (format === "individual") setPeople(1);
  }, [format]);

  const price =
    format === "individual" ? (selected.priceIndividual ?? selected.price) :
    format === "couple" ? (selected.priceCouple ?? selected.price * 2) :
    selected.price * people;

  const formatLabel = { group: "Групповой", individual: "Индивидуальный", couple: "Свидание (вдвоём)" }[format];

  const phoneValid = /^[\d\+][\d\s\-\(\)]{8,}$/.test(phone.trim());
  const canSubmit = name.trim() && phone.trim() && date && time && people >= 1;

  async function handleSubmit() {
    if (!canSubmit) {
      setError("Заполните все обязательные поля");
      return;
    }
    if (!phoneValid) {
      setError("Введите корректный номер телефона, например +7 999 123-45-67");
      return;
    }
    setError(null);
    setLoading(true);

    const bookingPayload = {
      workshopId: selected.id,
      workshopName: selected.name,
      format,
      price,
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim() || undefined,
      date,
      time,
      people,
    };

    try {
      // 1) Сохраняем запись + шлём уведомление в Telegram
      const bookRes = await fetch("/api/workshops/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bookingPayload),
      });
      const bookData = await bookRes.json() as { ok: boolean; error?: string };
      if (!bookData.ok) {
        setError(bookData.error ?? "Ошибка при записи");
        setLoading(false);
        return;
      }

      if (!payNow) {
        setSuccess(true);
        setLoading(false);
        return;
      }

      // 2) Онлайн-оплата
      const orderId = generateOrderId();
      const origin = window.location.origin;
      const res = await fetch("/api/payment/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          amount: price * 100,
          description: `Мастер-класс: ${selected.name} (${formatLabel})`,
          customerName: name.trim(),
          customerPhone: phone.trim(),
          customerEmail: email.trim() || undefined,
          successUrl: `${origin}/?workshop_payment=success`,
          failUrl: `${origin}/?workshop_payment=fail`,
        }),
      });
      const data = await res.json() as { ok: boolean; paymentUrl?: string; error?: string };
      if (data.ok && data.paymentUrl) {
        window.location.href = data.paymentUrl;
      } else {
        setError(data.error ?? "Ошибка при создании платежа. Запись сохранена, мы свяжемся с вами.");
        setSuccess(true);
        setLoading(false);
      }
    } catch {
      setError("Нет соединения. Попробуйте ещё раз.");
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[9998] flex items-center justify-center px-4">
      <div className="absolute inset-0 bg-graphite/60 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-warm-white w-full max-w-[520px] max-h-[90vh] overflow-y-auto shadow-2xl rounded-3xl">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-9 h-9 flex items-center justify-center text-graphite/60 hover:text-graphite transition-colors z-10"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>

        <div className="p-7 md:p-9">
          {success ? (
            <div className="text-center py-10">
              <div className="w-14 h-14 rounded-full bg-graphite flex items-center justify-center mx-auto mb-5">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FDFAF6" strokeWidth="2">
                  <path d="M20 6L9 17l-5-5"/>
                </svg>
              </div>
              <h3 className="font-display text-2xl font-normal text-graphite mb-3">Заявка отправлена!</h3>
              <p className="font-body text-[14px] text-graphite-light leading-relaxed mb-6">
                Мы получили вашу запись на «{selected.name}» и свяжемся с вами для подтверждения.
              </p>
              <button onClick={onClose} className="btn-main btn-solid text-xs tracking-[0.18em]">Закрыть</button>
            </div>
          ) : (
            <>
              <h3 className="font-display text-[26px] font-normal text-graphite mb-1.5 leading-tight">
                {workshops && workshops.length > 1 ? "Запись на мастер-класс" : selected.name}
              </h3>
              <p className="font-body text-[13px] text-graphite-light mb-6">г. Казань, ул. Ямашева, 36{selected.duration ? ` · ${selected.duration}` : ""}</p>

              {/* Выбор мастер-класса */}
              {workshops && workshops.length > 1 && (
                <div className="mb-5">
                  <label className="block font-body text-[11px] font-medium tracking-[0.14em] uppercase text-graphite-light mb-2.5">Мастер-класс</label>
                  <div className="grid grid-cols-1 gap-2">
                    {workshops.map((w) => (
                      <button
                        key={w.id}
                        onClick={() => setSelected(w)}
                        className={`flex items-center gap-3 px-3 py-2.5 border rounded-xl text-left transition-all ${
                          selected.id === w.id ? "border-graphite bg-graphite text-warm-white" : "border-sand bg-transparent text-graphite hover:border-graphite/40"
                        }`}
                      >
                        {w.img && (
                          <img src={w.img} alt="" className="w-11 h-11 object-cover shrink-0 rounded-lg" />
                        )}
                        <span className="min-w-0">
                          <span className="font-body text-[14px] font-medium block truncate">{w.name}</span>
                          <span className={`font-body text-[11px] block ${selected.id === w.id ? "text-warm-white/60" : "text-graphite-light"}`}>
                            от {w.price.toLocaleString("ru-RU")} ₽{w.duration ? ` · ${w.duration}` : ""}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Формат */}
              <div className="mb-5">
                <label className="block font-body text-[11px] font-medium tracking-[0.14em] uppercase text-graphite-light mb-2.5">Формат</label>
                <div className="grid grid-cols-1 gap-2">
                  {([
                    { key: "group" as Format, label: "Групповой", price: selected.price, sub: "за человека" },
                    { key: "individual" as Format, label: "Индивидуальный", price: selected.priceIndividual ?? selected.price, sub: "1 на 1 с мастером" },
                    ...(selected.priceCouple ? [{ key: "couple" as Format, label: "Свидание (вдвоём)", price: selected.priceCouple, sub: "за двоих" }] : []),
                  ]).map((f) => (
                    <button
                      key={f.key}
                      onClick={() => setFormat(f.key)}
                      className={`flex items-center justify-between px-4 py-3 border rounded-xl text-left transition-all ${
                        format === f.key ? "border-graphite bg-graphite text-warm-white" : "border-sand bg-transparent text-graphite hover:border-graphite/40"
                      }`}
                    >
                      <span>
                        <span className="font-body text-[14px] font-medium block">{f.label}</span>
                        <span className={`font-body text-[11px] block ${format === f.key ? "text-warm-white/60" : "text-graphite-light"}`}>{f.sub}</span>
                      </span>
                      <span className="font-display text-[18px] font-normal shrink-0 ml-3">{f.price.toLocaleString("ru-RU")} ₽</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Дата / время */}
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div>
                  <label className="block font-body text-[11px] font-medium tracking-[0.14em] uppercase text-graphite-light mb-2">Дата</label>
                  <input
                    type="date"
                    value={date}
                    min={new Date().toISOString().split("T")[0]}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full border border-sand bg-transparent px-3 py-2.5 font-body text-[14px] text-graphite focus:outline-none focus:border-graphite rounded-xl transition-colors"
                  />
                </div>
                <div>
                  <label className="block font-body text-[11px] font-medium tracking-[0.14em] uppercase text-graphite-light mb-2">Время</label>
                  <select
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full border border-sand bg-transparent px-3 py-2.5 font-body text-[14px] text-graphite focus:outline-none focus:border-graphite rounded-xl transition-colors"
                  >
                    <option value="">Выбрать</option>
                    {["11:00", "13:00", "15:00", "17:00", "19:00"].map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Количество человек — только для группового формата */}
              {format === "group" && (
                <div className="mb-4">
                  <label className="block font-body text-[11px] font-medium tracking-[0.14em] uppercase text-graphite-light mb-2">Количество человек</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={people}
                    onChange={(e) => setPeople(Math.max(1, Number(e.target.value)))}
                    className="w-full border border-sand bg-transparent px-3 py-2.5 font-body text-[14px] text-graphite focus:outline-none focus:border-graphite rounded-xl transition-colors"
                  />
                </div>
              )}

              {/* Имя / телефон / email */}
              <div className="space-y-3 mb-4">
                <input
                  type="text"
                  placeholder="Ваше имя *"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full border border-sand bg-transparent px-3 py-2.5 font-body text-[14px] text-graphite placeholder:text-graphite-light/60 focus:outline-none focus:border-graphite rounded-xl transition-colors"
                />
                <div>
                  <input
                    type="tel"
                    placeholder="Телефон *"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className={`w-full border bg-transparent px-3 py-2.5 font-body text-[14px] text-graphite placeholder:text-graphite-light/60 focus:outline-none focus:border-graphite rounded-xl transition-colors ${
                      phone.trim() && !phoneValid ? "border-red-400" : "border-sand"
                    }`}
                  />
                  {phone.trim() && !phoneValid && (
                    <p className="font-body text-[11px] text-red-600 mt-1.5">Например: +7 999 123-45-67</p>
                  )}
                </div>
                <input
                  type="email"
                  placeholder="Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full border border-sand bg-transparent px-3 py-2.5 font-body text-[14px] text-graphite placeholder:text-graphite-light/60 focus:outline-none focus:border-graphite rounded-xl transition-colors"
                />
              </div>

              {/* Оплата сейчас / бронь */}
              <div className="mb-5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setPayNow(true)}
                    className={`px-3 py-2.5 border rounded-xl font-body text-[12px] tracking-[0.05em] transition-all ${
                      payNow ? "border-graphite bg-graphite text-warm-white" : "border-sand text-graphite hover:border-graphite/40"
                    }`}
                  >
                    Оплатить сейчас
                  </button>
                  <button
                    onClick={() => setPayNow(false)}
                    className={`px-3 py-2.5 border rounded-xl font-body text-[12px] tracking-[0.05em] transition-all ${
                      !payNow ? "border-graphite bg-graphite text-warm-white" : "border-sand text-graphite hover:border-graphite/40"
                    }`}
                  >
                    Забронировать
                  </button>
                </div>
                <p className="font-body text-[11px] text-graphite-light mt-2">
                  {payNow ? "Оплата онлайн подтверждает место сразу." : "Место бронируется без предоплаты, оплата на месте."}
                </p>
              </div>

              {error && (
                <p className="font-body text-[13px] text-red-700 mb-4">{error}</p>
              )}

              <div className="flex items-center justify-between pt-4 border-t border-sand">
                <span className="font-body text-[13px] text-graphite-light">Итого</span>
                <span className="font-display text-[24px] font-normal text-graphite">{price.toLocaleString("ru-RU")} ₽</span>
              </div>

              <button
                onClick={handleSubmit}
                disabled={loading || !canSubmit || !phoneValid}
                className="btn-main btn-solid w-full mt-5 text-xs tracking-[0.18em] disabled:opacity-50"
              >
                {loading ? "Отправляем..." : payNow ? "Оплатить и записаться" : "Записаться"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
