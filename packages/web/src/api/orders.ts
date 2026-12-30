import { Hono } from "hono";
import { notifyTelegram } from "./telegram";

/*
 * При доставке СДЭК заказ создаётся автоматически в системе СДЭК —
 * это и есть "запись" о заказе. При самовывозе такой автоматической
 * записи не появляется, поэтому шлём уведомление в Telegram, чтобы
 * Николай знал, что заказ оплачен и его нужно подготовить к выдаче.
 */
const orders = new Hono()

  /* POST /api/orders/pickup-notify — уведомление о заказе с самовывозом */
  .post("/pickup-notify", async (c) => {
    try {
      const body = await c.req.json<{
        orderId: string;
        paymentId?: string;
        customerName: string;
        customerPhone: string;
        customerEmail?: string;
        comment?: string;
        items: Array<{ name: string; price: number; quantity: number }>; // price в копейках
        total: number; // в копейках
      }>();

      const itemsText = body.items
        .map(i => `• ${i.name} × ${i.quantity} — ${(i.price * i.quantity / 100).toLocaleString("ru-RU")} ₽`)
        .join("\n");

      await notifyTelegram(
        `🛍 <b>Новый заказ — самовывоз!</b>\n\n` +
        `<b>Заказ:</b> ${body.orderId}\n` +
        `${itemsText}\n\n` +
        `<b>Итого оплачено:</b> ${(body.total / 100).toLocaleString("ru-RU")} ₽\n\n` +
        `<b>Имя:</b> ${body.customerName}\n` +
        `<b>Телефон:</b> ${body.customerPhone}\n` +
        (body.customerEmail ? `<b>Email:</b> ${body.customerEmail}\n` : "") +
        (body.comment ? `<b>Комментарий:</b> ${body.comment}\n` : "") +
        `\n📍 Забирают в мастерской: г. Казань, ул. Ямашева, 36\n` +
        (body.paymentId ? `\n#заказ_${body.paymentId}` : "")
      );

      return c.json({ ok: true });
    } catch (e) {
      console.error("[orders] pickup-notify:", e);
      return c.json({ ok: false, error: "Ошибка сервера" }, 500);
    }
  });

export default orders;
