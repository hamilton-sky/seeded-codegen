import { Route, Routes } from "react-router-dom";
import { ReadingDetail, ReadingForm, ReadingsList } from "./pages/readings";
import { VanDetail, VanForm, VansList } from "./pages/vans";
import { PageAlert, Shell } from "./ui";

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<VansList />} />
        <Route path="vans" element={<VansList />} />
        <Route path="vans/new" element={<VanForm />} />
        <Route path="vans/:id" element={<VanDetail />} />
        <Route path="vans/:id/edit" element={<VanForm />} />
        <Route path="readings" element={<ReadingsList />} />
        <Route path="readings/new" element={<ReadingForm />} />
        <Route path="readings/:id" element={<ReadingDetail />} />
        <Route path="readings/:id/edit" element={<ReadingForm />} />
        <Route path="*" element={<PageAlert testid="app-alert" message="Nothing is at this address." />} />
      </Route>
    </Routes>
  );
}
