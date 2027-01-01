"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { useBrand } from "./LivePlatform";
import { Brand } from "./UI";
import { ThemeToggle } from "./Controls";
import Icon from "./ArenaIcon";
import LogoutButton from "@/app/(arena)/dashboard/LogoutButton";

export interface NavbarProps {
  inbox?: React.ReactNode;
  user?: { name: string; role: string } | null;
}

const links = [["/hackathons","Hackathons"],["/#how","How it works"],["/#rewards","Prizes"],["/#faq","FAQ"]];
export default function Navbar({ user, inbox }: NavbarProps) {
  const path=usePathname();
  const [open,setOpen]=useState(false);
  return <header className="public-head" onKeyDown={e=>{if(e.key==="Escape")setOpen(false)}}>
    <div className="wrap mast">
      <Brand name={useBrand()}/>
      <nav id="public-links" data-open={open} aria-label="Main">
        {links.map(([url,label])=><Link key={url} href={url} aria-current={path===url?"page":undefined} onClick={()=>setOpen(false)}>{label}</Link>)}
        {user?.role==="ADMIN"&&<Link href="/admin">Admin</Link>}
        {user && <LogoutButton/>}
        {!user && <Link className="mobile-only" href="/register">Create account</Link>}
      </nav>
      <div className="account"><ThemeToggle/>{inbox}
        {user?<Link className="btn" href="/dashboard">Dashboard</Link>:<>
          <Link href="/login">Sign in</Link><Link className="btn signup" href="/register">Get started</Link></>}
        <button className="icon-btn mobile-only" aria-label="Navigation" aria-expanded={open} aria-controls="public-links" onClick={()=>setOpen(!open)}><Icon name="menu" className="size-5"/></button>
      </div>
    </div>
  </header>;
}
