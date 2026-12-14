/**
 * The founding offer: half off every paid plan, for as long as the subscription runs,
 * for anyone who subscribes with code FOUNDING before the offer ends.
 */
export const FOUNDING = {
  code: "FOUNDING",
  /** The Stripe coupon behind the code. Made on the first checkout if it does not exist yet. */
  couponId: "ignita-founding-50-forever",
  percentOff: 50,
  /** The end of March 31, 2027, Bangkok time. */
  endsAt: new Date("2027-03-31T23:59:59+07:00"),
  endsLabel: "March 31, 2027",
} as const;

export function foundingActive(now = new Date()): boolean {
  return now.getTime() <= FOUNDING.endsAt.getTime();
}

/** Dollars after the founding discount: 9 becomes 4.5. */
export function foundingPrice(dollars: number): number {
  return Math.round(dollars * (100 - FOUNDING.percentOff)) / 100;
}

/** "$9" or "$4.50". */
export function usd(dollars: number): string {
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

/** Added to upgrade messages for Free workspaces while the offer runs. */
export function foundingHint(now = new Date()): string {
  return foundingActive(now) ? ` Code ${FOUNDING.code} takes ${FOUNDING.percentOff}% off forever.` : "";
}
