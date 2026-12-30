import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";

export interface Workshop {
  id: number;
  name: string;
  desc: string;
  price: number;          // базовая цена с человека
  priceIndividual?: number; // цена индивидуального формата
  priceCouple?: number;     // цена формата "свидание" за двоих
  duration?: string;
  img?: string;
}

export interface Booking {
  id: number;
  workshopId: number;
  workshopName: string;
  format: "group" | "individual" | "couple";
  price: number;
  name: string;
  phone: string;
  email?: string;
  date: string;      // ISO date
  time: string;       // HH:MM
  people: number;
  createdAt: string;
  status: "new" | "confirmed" | "cancelled";
}

const DATA_DIR = join(process.cwd(), "data");
const WORKSHOPS_FILE = join(DATA_DIR, "workshops.json");
const BOOKINGS_FILE = join(DATA_DIR, "bookings.json");

const INITIAL_WORKSHOPS: Workshop[] = [
  {
    id: 1,
    name: "Мастер-класс по гончарной лепке",
    desc: "Создание посуды на гончарном круге своими руками. Никакого опыта не нужно — мастер поможет на каждом этапе. Готовое изделие заберёте домой после обжига.",
    price: 2000,
    priceIndividual: 2500,
    duration: "1.5–2 часа",
    img: "/workshop-pottery-new.jpg",
  },
  {
    id: 2,
    name: "Мастер-класс на гончарном круге",
    desc: "Формовка изделия на гончарном круге — классика керамического ремесла. Формат для одного или в паре (свидание).",
    price: 2300,
    priceCouple: 5000,
    duration: "1.5–2 часа",
    img: "/studio.jpg",
  },
  {
    id: 3,
    name: "Мастер-класс по лепке больших ваз",
    desc: "Создание крупной вазы вручную — лепка жгутом или на круге, для тех, кто хочет попробовать масштабную работу с глиной. Готовое изделие заберёте после обжига и глазуровки.",
    price: 3500,
    duration: "2–2.5 часа",
    img: "/workshop-vase.jpg",
  },
];

function ensureDir() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
}

export function loadWorkshops(): Workshop[] {
  ensureDir();
  if (!existsSync(WORKSHOPS_FILE)) {
    writeFileSync(WORKSHOPS_FILE, JSON.stringify(INITIAL_WORKSHOPS, null, 2), "utf-8");
    return INITIAL_WORKSHOPS;
  }
  try {
    const raw = readFileSync(WORKSHOPS_FILE, "utf-8");
    return JSON.parse(raw) as Workshop[];
  } catch {
    return INITIAL_WORKSHOPS;
  }
}

export function saveWorkshops(workshops: Workshop[]) {
  ensureDir();
  writeFileSync(WORKSHOPS_FILE, JSON.stringify(workshops, null, 2), "utf-8");
}

export function loadBookings(): Booking[] {
  ensureDir();
  if (!existsSync(BOOKINGS_FILE)) {
    writeFileSync(BOOKINGS_FILE, JSON.stringify([], null, 2), "utf-8");
    return [];
  }
  try {
    const raw = readFileSync(BOOKINGS_FILE, "utf-8");
    return JSON.parse(raw) as Booking[];
  } catch {
    return [];
  }
}

export function saveBookings(bookings: Booking[]) {
  ensureDir();
  writeFileSync(BOOKINGS_FILE, JSON.stringify(bookings, null, 2), "utf-8");
}

export function addBooking(booking: Omit<Booking, "id" | "createdAt" | "status">): Booking {
  const bookings = loadBookings();
  const nextId = bookings.length > 0 ? Math.max(...bookings.map(b => b.id)) + 1 : 1;
  const newBooking: Booking = {
    ...booking,
    id: nextId,
    createdAt: new Date().toISOString(),
    status: "new",
  };
  bookings.push(newBooking);
  saveBookings(bookings);
  return newBooking;
}
