export type Fuel = "diesel" | "petrol" | "electric";

export interface Van {
  id: string;
  plate: string;
  make: string;
  fuel: Fuel;
  tankLitres: number | null;
  odometerKm: number | null;
  readingCount: number;
  litresTotal: number;
  costTotal: number;
}

export interface Reading {
  id: string;
  vanId: string;
  readAt: string;
  odometerKm: number;
  litres: number | null;
  cost: number | null;
  driver: string;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export const FUEL_OPTIONS = [
  { value: "diesel", label: "diesel" },
  { value: "petrol", label: "petrol" },
  { value: "electric", label: "electric" },
];
