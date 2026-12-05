import { confirmedFor, type ShiftRow, type SignupRow, type VolunteerRow } from "./store.ts";

export function shiftOut(s: ShiftRow, sgs: SignupRow[]) {
  const filled = confirmedFor(sgs, s.id).length;
  return {
    id: s.id,
    title: s.title,
    startsAt: s.startsAt.toISOString(),
    endsAt: s.endsAt.toISOString(),
    cap: s.cap,
    filled,
    spotsLeft: s.cap - filled,
    status: s.status,
  };
}

export function volunteerOut(v: VolunteerRow, shs: ShiftRow[], sgs: SignupRow[]) {
  const mine = sgs.filter((g) => g.volunteerId === v.id && g.status === "confirmed");
  const shiftsMine = mine.flatMap((g) => {
    const s = shs.find((x) => x.id === g.shiftId);
    return s ? [{ id: s.id, title: s.title, startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(), status: s.status }] : [];
  });
  return {
    id: v.id,
    fullName: v.fullName,
    phone: v.phone,
    email: v.email,
    userName: v.userName,
    shiftCount: mine.length,
    shifts: shiftsMine,
  };
}

export function signupOut(g: SignupRow) {
  return {
    id: g.id,
    shiftId: g.shiftId,
    volunteerId: g.volunteerId,
    status: g.status,
    signedUpBy: g.signedUpBy,
    createdAt: g.createdAt.toISOString(),
  };
}
