import { Hono } from "hono";
import { validatePromocode, calculateDiscount, incrementUsage } from "./promocodes-store";

const promocodes = new Hono()

  /* POST /api/promocodes/check — { code, amount } → { ok, discount, newTotal, type, value } */
  .post("/check", async (c) => {
    const body = await c.req.json<{ code: string; amount: number }>();
    if (!body.code || typeof body.amount !== "number") {
      return c.json({ ok: false, error: "Некорректный запрос" }, 400);
    }
    const result = validatePromocode(body.code);
    if (!result.ok) {
      return c.json({ ok: false, error: result.error }, 200);
    }
    const discount = calculateDiscount(result.promo, body.amount);
    return c.json({
      ok: true,
      code: result.promo.code,
      type: result.promo.type,
      value: result.promo.value,
      discount,
      newTotal: Math.max(0, body.amount - discount),
    }, 200);
  })

  /* POST /api/promocodes/use — увеличить счётчик использования после успешного создания платежа */
  .post("/use", async (c) => {
    const body = await c.req.json<{ code: string }>();
    if (!body.code) return c.json({ ok: false, error: "Код не указан" }, 400);
    incrementUsage(body.code);
    return c.json({ ok: true }, 200);
  });

export default promocodes;
