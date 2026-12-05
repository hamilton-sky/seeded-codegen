import { Route, Routes } from "react-router-dom";
import { Shell } from "./Shell";
import { Banner } from "./ui";
import { VanDetail, VanForm, VansList } from "./pages/vans";
import { ReadingDetail, ReadingForm, ReadingsList } from "./pages/readings";

export function App() {
  return (
    <Shell>
      <Routes>
        <Route index element={<VansList />} />
        <Route path="vans" element={<VansList />} />
        <Route path="vans/new" element={<VanForm mode="new" />} />
        <Route path="vans/:id" element={<VanDetail />} />
        <Route path="vans/:id/edit" element={<VanForm mode="edit" />} />
        <Route path="readings" element={<ReadingsList />} />
        <Route path="readings/new" element={<ReadingForm mode="new" />} />
        <Route path="readings/:id" element={<ReadingDetail />} />
        <Route path="readings/:id/edit" element={<ReadingForm mode="edit" />} />
        <Route path="*" element={<Banner testId="app-alert" message="This page does not exist." />} />
      </Routes>
    </Shell>
  );
}
