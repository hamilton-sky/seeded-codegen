import type { MouseEvent, ReactNode } from "react";

export type Navigate = (to: string) => void;

export function Alert({ testId, message }: { testId: string; message: string }) {
  return (
    <p role="alert" data-testid={testId}>
      {message}
    </p>
  );
}

// A link that changes page without a full reload.
export function NavLink({
  to,
  navigate,
  testId,
  children,
}: {
  to: string;
  navigate: Navigate;
  testId?: string;
  children: ReactNode;
}) {
  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    navigate(to);
  }
  return (
    <a href={to} onClick={onClick} data-testid={testId}>
      {children}
    </a>
  );
}

export function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}
