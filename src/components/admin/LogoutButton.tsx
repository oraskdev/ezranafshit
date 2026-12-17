"use client";

export function LogoutButton() {
  return (
    <button
      type="button"
      className="btn btn--small btn--quiet"
      onClick={async () => {
        await fetch("/api/admin/logout", { method: "POST" });
        window.location.assign("/admin/login");
      }}
      data-testid="admin-logout"
    >
      יציאה
    </button>
  );
}
