import { getSession } from "@/lib/auth";
import NavbarClient, { type NavbarProps } from "./NavbarClient";
import Notifications from "./Notifications";

export default async function Navbar({ user }: NavbarProps) {
  const identity = user === undefined ? await getSession() : user;
  return <NavbarClient user={identity ? {name: identity.name, role: identity.role} : null} inbox={identity ? <Notifications /> : null} />;
}
