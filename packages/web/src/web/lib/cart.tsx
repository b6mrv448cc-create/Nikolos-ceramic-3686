import { createContext, useContext, useState, useCallback, ReactNode } from "react";

export interface CartItem {
  id: number;
  name: string;
  price: number;        // числовое значение в рублях (мин. цена)
  priceLabel: string;   // "от 1 900 ₽"
  img: string;
  quantity: number;
  weight: number;       // г (товар + упаковка)
  boxL: number;         // длина коробки, см
  boxW: number;         // ширина коробки, см
  boxH: number;         // высота коробки, см
  stock?: number;       // остаток на складе (undefined = не ограничено)
}

interface CartCtx {
  items: CartItem[];
  add: (item: Omit<CartItem, "quantity">) => void;
  remove: (id: number) => void;
  updateQty: (id: number, qty: number) => void;
  clear: () => void;
  total: number;        // сумма в рублях
  count: number;        // кол-во позиций
  isMaxed: (id: number, stock?: number) => boolean;
}

const CartContext = createContext<CartCtx | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);

  const add = useCallback((item: Omit<CartItem, "quantity">) => {
    setItems(prev => {
      const exists = prev.find(i => i.id === item.id);
      if (exists) {
        // Не даём добавить больше, чем есть в наличии
        if (item.stock !== undefined && exists.quantity >= item.stock) return prev;
        return prev.map(i => i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i);
      }
      // Товара нет в наличии вовсе
      if (item.stock !== undefined && item.stock <= 0) return prev;
      return [...prev, { ...item, quantity: 1 }];
    });
  }, []);

  const remove = useCallback((id: number) => {
    setItems(prev => prev.filter(i => i.id !== id));
  }, []);

  const updateQty = useCallback((id: number, qty: number) => {
    if (qty < 1) return;
    setItems(prev => prev.map(i => {
      if (i.id !== id) return i;
      const capped = i.stock !== undefined ? Math.min(qty, i.stock) : qty;
      return { ...i, quantity: capped };
    }));
  }, []);

  const clear = useCallback(() => setItems([]), []);

  const total = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const count = items.reduce((s, i) => s + i.quantity, 0);

  /** Достиг ли товар предела остатка в корзине (используется, чтобы заблокировать повторное добавление) */
  const isMaxed = useCallback((id: number, stock?: number) => {
    if (stock === undefined) return false;
    const inCart = items.find(i => i.id === id)?.quantity ?? 0;
    return inCart >= stock;
  }, [items]);

  return (
    <CartContext.Provider value={{ items, add, remove, updateQty, clear, total, count, isMaxed }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be inside CartProvider");
  return ctx;
}
