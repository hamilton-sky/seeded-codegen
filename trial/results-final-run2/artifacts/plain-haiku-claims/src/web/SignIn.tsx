import { useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { queryClient } from './queryClient.ts';
import { FieldFrame, SelectBox, TextBox } from './fields.tsx';

/** Who the UI acts as: a user name and an optional role, kept in the browser. */
export function SignIn() {
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState('');
  const [role, setRole] = useState('');

  const current = localStorage.getItem('codegen-user-id');
  const currentRole = localStorage.getItem('codegen-user-role');

  const save = () => {
    const name = user.trim();
    if (name) {
      localStorage.setItem('codegen-user-id', name);
      if (role) localStorage.setItem('codegen-user-role', role);
      else localStorage.removeItem('codegen-user-role');
    } else {
      localStorage.removeItem('codegen-user-id');
      localStorage.removeItem('codegen-user-role');
    }
    void queryClient.invalidateQueries();
    setOpen(false);
  };

  const label = current ? `${current}${currentRole ? ` (${currentRole})` : ''}` : 'Nobody signed in';

  return (
    <>
      <Button
        color="inherit"
        data-testid="signin-open"
        onClick={() => {
          setUser(current ?? '');
          setRole(currentRole ?? '');
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Who is acting</DialogTitle>
        <DialogContent>
          <FieldFrame id="signin-user" label="User name">
            <TextBox id="signin-user" testid="signin-user" value={user} onChange={setUser} />
          </FieldFrame>
          <FieldFrame id="signin-role" label="Role">
            <SelectBox id="signin-role" testid="signin-role" value={role} onChange={setRole}>
              <option value="">None (customer)</option>
              <option value="adjuster">adjuster</option>
              <option value="finance">finance</option>
              <option value="manager">manager</option>
            </SelectBox>
          </FieldFrame>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="contained" data-testid="signin-save" onClick={save}>
            Save
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
