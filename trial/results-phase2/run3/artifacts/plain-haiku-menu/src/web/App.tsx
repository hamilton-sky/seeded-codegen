import { Route, Routes } from "react-router";

import { Layout } from "./components/Layout";
import { Alert } from "./components/ui";
import { DishLineDetailPage, DishLineEditPage, DishLineNewPage, DishLinesListPage } from "./pages/dish-lines";
import { IngredientDetailPage, IngredientEditPage, IngredientNewPage, IngredientsListPage } from "./pages/ingredients";
import { DishDetailPage, DishEditPage, DishNewPage, DishesListPage } from "./pages/dishes";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DishesListPage />} />
        <Route path="dishes" element={<DishesListPage />} />
        <Route path="dishes/new" element={<DishNewPage />} />
        <Route path="dishes/:id" element={<DishDetailPage />} />
        <Route path="dishes/:id/edit" element={<DishEditPage />} />
        <Route path="ingredients" element={<IngredientsListPage />} />
        <Route path="ingredients/new" element={<IngredientNewPage />} />
        <Route path="ingredients/:id" element={<IngredientDetailPage />} />
        <Route path="ingredients/:id/edit" element={<IngredientEditPage />} />
        <Route path="dish-lines" element={<DishLinesListPage />} />
        <Route path="dish-lines/new" element={<DishLineNewPage />} />
        <Route path="dish-lines/:id" element={<DishLineDetailPage />} />
        <Route path="dish-lines/:id/edit" element={<DishLineEditPage />} />
        <Route path="*" element={<Alert testid="home-alert">That page doesn't exist.</Alert>} />
      </Route>
    </Routes>
  );
}
