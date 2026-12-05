import { create } from "zustand";

/** The work order form's photo: uploaded first, then attached when the form is sent. */
interface PhotoState {
  id: string | null;
  name: string | null;
  uploading: boolean;
}

interface WorkOrderFormStore extends PhotoState {
  reset: (photo?: { id: string; name: string } | null) => void;
  setPhoto: (photo: { id: string; name: string } | null) => void;
  setUploading: (uploading: boolean) => void;
}

export const useWorkOrderFormStore = create<WorkOrderFormStore>((set) => ({
  id: null,
  name: null,
  uploading: false,
  reset: (photo) => set({ id: photo?.id ?? null, name: photo?.name ?? null, uploading: false }),
  setPhoto: (photo) => set({ id: photo?.id ?? null, name: photo?.name ?? null }),
  setUploading: (uploading) => set({ uploading }),
}));
