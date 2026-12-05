import type { ReactNode } from "react";
import { Paper, Stack, Typography } from "@mui/material";

export function EmptyState({ testId, message, action }: { testId: string; message: string; action?: ReactNode }) {
  return (
    <Paper variant="outlined" data-testid={testId} sx={{ p: 4, textAlign: "center" }}>
      <Stack spacing={2} sx={{ alignItems: "center" }}>
        <Typography color="text.secondary">{message}</Typography>
        {action}
      </Stack>
    </Paper>
  );
}
