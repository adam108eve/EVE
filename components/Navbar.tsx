import NavbarClient, { type NavbarProps } from "./NavbarClient";
import Notifications from "./Notifications";

export default function Navbar({ user }: NavbarProps) {
  return <NavbarClient user={user} inbox={user ? <Notifications /> : null} />;
}
