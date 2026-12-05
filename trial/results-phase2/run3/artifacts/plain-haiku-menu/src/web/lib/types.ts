export type Unit = "kg" | "l" | "each";
export type Section = "starter" | "main" | "dessert" | "drink";
export type DishStatus = "draft" | "on-menu" | "retired";

export interface Ingredient {
  id: string;
  name: string;
  unit: Unit;
  costPerUnit: number;
}

export interface Dish {
  id: string;
  name: string;
  section: Section;
  price: number;
  cost: number;
  margin: number;
  lowMargin: boolean;
  lineCount: number;
  status: DishStatus;
}

export interface DishLine {
  id: string;
  dishId: string;
  ingredientId: string;
  quantity: number;
  lineCost: number;
}

export interface Option {
  value: string;
  label: string;
}
