import type { ReactNode } from "react";
import { Layout } from "./components/Layout";
import { Alert } from "./components/ui";
import { DishDetail, DishEdit, DishForm, DishList } from "./pages/Dishes";
import { IngredientDetail, IngredientEdit, IngredientForm, IngredientList } from "./pages/Ingredients";
import { useLocation } from "./lib/router";

/** Routes: /ui/ingredients..., /ui/dishes..., with /ui/ itself showing the ingredients list. */
function renderRoute(path: string): ReactNode {
  const [resource, id, action] = path.replace(/^\/ui\/?/, "").split("/").filter((part) => part !== "");

  if (resource === undefined || resource === "ingredients") {
    if (id === undefined) return <IngredientList />;
    if (id === "new") return <IngredientForm />;
    if (action === undefined) return <IngredientDetail id={id} />;
    if (action === "edit") return <IngredientEdit id={id} />;
  }

  if (resource === "dishes") {
    if (id === undefined) return <DishList />;
    if (id === "new") return <DishForm />;
    if (action === undefined) return <DishDetail id={id} />;
    if (action === "edit") return <DishEdit id={id} />;
  }

  return <Alert>Page not found.</Alert>;
}

export function App() {
  const { path } = useLocation();
  return <Layout>{renderRoute(path)}</Layout>;
}
