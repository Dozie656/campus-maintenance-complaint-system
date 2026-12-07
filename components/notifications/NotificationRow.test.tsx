type SessionUser = {
  id: string;
  email: string;
  name: string | null;
  role: "reporter" | "dicht_admin" | "dicht_technician" | null;
};

type SessionData = { user: SessionUser } | null;

let currentSession: SessionData = null;

jest.mock("better-auth/react", () => ({
  createAuthClient: () => ({
    useSession: () => ({
      data: currentSession,
      isPending: false,
      refetch: jest.fn(),
    }),
  }),
}));

import { render, screen } from "@testing-library/react";
import { RoleProvider } from "@/lib/auth/role-context";
import { NotificationRow } from "./NotificationRow";
import type { Notification } from "./useNotifications";

const notification: Notification = {
  _id: "n_1",
  complaintId: "c_1",
  recipientId: "user_1",
  type: "assignment",
  message: "You were assigned a complaint",
  read: true,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function renderWithRole(
  role: "reporter" | "dicht_admin" | "dicht_technician",
) {
  currentSession = {
    user: {
      id: "user_1",
      email: `${role}@example.com`,
      name: "Test User",
      role,
    },
  };
  return render(
    <RoleProvider>
      <ul>
        <NotificationRow
          notification={notification}
          onMarkAsRead={jest.fn()}
          onClose={jest.fn()}
        />
      </ul>
    </RoleProvider>,
  );
}

describe("NotificationRow", () => {
  test("sends technicians to their own assignment detail route", () => {
    renderWithRole("dicht_technician");
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/technician/assignments/c_1",
    );
  });

  test("sends reporters to the complaint detail route", () => {
    renderWithRole("reporter");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/complaints/c_1");
  });
});
