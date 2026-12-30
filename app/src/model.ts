// Synthetic whole-unit scenarios. The contract uses encrypted integers and six token decimals.
export function settle(sales: number, three: boolean, transfer: string) {
  const eligible = Math.min(sales, 5500, 6000);
  const rate = eligible >= 5000 ? 4 : eligible >= 1000 ? 2 : 0;
  const due = (eligible * rate) / 10;
  const first = transfer === "Full" ? due : transfer === "Half" ? due / 2 : 0;
  const second = transfer === "Neither pass" ? 0 : due - first;
  const paid = first + second,
    unpaid = due - paid;
  const released = three && unpaid === 0;
  const total = paid + (three ? 400 : 0);
  return {
    eligible,
    rate,
    due,
    first,
    second,
    paid,
    unpaid,
    released,
    total,
    refund: released ? 3200 - total : 0,
  };
}
