import { useQuery } from "@tanstack/react-query";
import type { Shift } from "../../shared/shifts.ts";
import type { Signup } from "../../shared/signups.ts";
import type { Volunteer } from "../../shared/volunteers.ts";
import { api, toQuery } from "./api.ts";

export const useVolunteers = () =>
  useQuery({ queryKey: ["volunteers", "list"], queryFn: () => api<Volunteer[]>("GET", "/volunteers") });

export const useVolunteer = (id: string) =>
  useQuery({ queryKey: ["volunteers", "one", id], queryFn: () => api<Volunteer>("GET", `/volunteers/${encodeURIComponent(id)}`) });

export const useShifts = (params: Record<string, string | undefined> = {}) =>
  useQuery({ queryKey: ["shifts", "list", params], queryFn: () => api<Shift[]>("GET", `/shifts${toQuery(params)}`) });

export const useShift = (id: string) =>
  useQuery({ queryKey: ["shifts", "one", id], queryFn: () => api<Shift>("GET", `/shifts/${encodeURIComponent(id)}`) });

export const useSignups = (params: Record<string, string | undefined> = {}) =>
  useQuery({ queryKey: ["signups", "list", params], queryFn: () => api<Signup[]>("GET", `/signups${toQuery(params)}`) });

export const useSignup = (id: string) =>
  useQuery({ queryKey: ["signups", "one", id], queryFn: () => api<Signup>("GET", `/signups/${encodeURIComponent(id)}`) });

export const useChildSignups = (parent: "shifts" | "volunteers", id: string, enabled: boolean) =>
  useQuery({
    queryKey: ["signups", "of", parent, id],
    queryFn: () => api<Signup[]>("GET", `/${parent}/${encodeURIComponent(id)}/signups`),
    enabled,
  });
