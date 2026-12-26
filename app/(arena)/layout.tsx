import { getSession } from "@/lib/auth";
import Navbar from "@/components/Navbar";
import Notifications from "@/components/Notifications";
import Arena from "./Arena";

export default async function ArenaLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession();
  if (!user) return <><Navbar user={null} />{children}</>;
  return <Arena name={user.name} admin={user.role === "ADMIN"} inbox={<Notifications viewer={user} />}>
    {children}
  </Arena>;
}
