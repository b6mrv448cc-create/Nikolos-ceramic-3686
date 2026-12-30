import { Hono } from "hono";
import { loadWorkshops, addBooking, loadBookings } from "./workshops-store";
import { notifyTelegram } from "./telegram";

const workshops = new Hono()

  /* GET /api/workshops — список мастер-классов */
  .get("/", (c) => {
    return c.json({ ok: true, workshops: loadWorkshops() });
  })

  /* POST /api/workshops/book — создать запись (до оплаты) */
  .post("/book", async (c) => {
    try {
      const body = await c.req.json<{
        workshopId: number;
        workshopName: string;
        format: "group" | "individual" | "couple";
        price: number;
        name: string;
        phone: string;
        email?: string;
        date: string;
        time: string;
        people: number;
      }>();

      if (!body.name || !body.phone || !body.date || !body.time) {
        return c.json({ ok: false, error: "Заполните все обязательные поля" }, 400);
      }

      const booking = addBooking({
        workshopId: body.workshopId,
        workshopName: body.workshopName,
        format: body.format,
        price: body.price,
        name: body.name,
        phone: body.phone,
        email: body.email,
        date: body.date,
        time: body.time,
        people: body.people,
      });

      const formatLabel = { group: "Групповой", individual: "Индивидуальный", couple: "Свидание (вдвоём)" }[body.format];

      await notifyTelegram(
        `🏺 <b>Новая запись на мастер-класс!</b>\n\n` +
        `<b>Мастер-класс:</b> ${body.workshopName}\n` +
        `<b>Формат:</b> ${formatLabel}\n` +
        `<b>Цена:</b> ${body.price} ₽\n\n` +
        `<b>Имя:</b> ${body.name}\n` +
        `<b>Телефон:</b> ${body.phone}\n` +
        (body.email ? `<b>Email:</b> ${body.email}\n` : "") +
        `<b>Дата:</b> ${body.date}\n` +
        `<b>Время:</b> ${body.time}\n` +
        `<b>Количество человек:</b> ${body.people}\n\n` +
        `#запись_${booking.id}`
      );

      return c.json({ ok: true, booking });
    } catch (err) {
      console.error(err);
      return c.json({ ok: false, error: "Ошибка сервера" }, 500);
    }
  })

  /* GET /api/workshops/bookings — список записей (для админки) */
  .get("/bookings", (c) => {
    const token = c.req.header("x-admin-token");
    if (token !== (process.env.ADMIN_TOKEN ?? "nk-admin-secret-f7x9q2025")) {
      return c.json({ ok: false, error: "Unauthorized" }, 401);
    }
    return c.json({ ok: true, bookings: loadBookings() });
  });

export default workshops;
