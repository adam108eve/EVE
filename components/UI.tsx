import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import Icon from "./ArenaIcon";

export function Brand({name}: {name: string}) {
  return <Link href="/" className="wordmark" aria-label={name + " home"}>
    <svg viewBox="0 0 36 34" fill="currentColor" width="33" height="33" aria-hidden>
      <path d="M0 31 15 3h8L8 31zm12 0 11-20 12 20h-8l-4-7-3.7 7z"/>
    </svg><span>{name}</span>
  </Link>;
}

export function Action({href, children, secondary = false}: {href:string; children:ReactNode; secondary?:boolean}) {
  return <Link className={secondary ? "btn secondary" : "btn"} href={href}>{children}
    {!secondary && <Icon name="arrow" className="size-4"/>}</Link>;
}

export function Button({busy, children, className="", disabled, ...props}: ComponentProps<"button"> & {busy?:boolean}) {
  return <button {...props} className={"btn "+className} aria-busy={busy} disabled={busy || disabled}>{children}</button>;
}

export function Empty({title, children}: {title:string; children:ReactNode}) {
  return <section className="panel empty"><h2>{title}</h2>{children}</section>;
}

export function Status({status}: {status:string}) {
  return <span className="status" data-state={status}>{status==="LIVE"?"Live":status==="UPCOMING"?"Upcoming":"Ended"}</span>;
}

export function FAQ({items}: {items: [string,ReactNode][]}) {
  return <div className="answers">{items.map(([question,answer])=>
    <details key={question}><summary>{question}</summary><div>{answer}</div></details>)}</div>;
}

export function Breadcrumb({href,children}:{href:string; children:ReactNode}) {
  return <nav aria-label="Breadcrumb" className="crumb"><Link href={href}>
    <Icon name="arrow" className="size-4 rotate-180"/>{children}</Link></nav>;
}

export function PageTitle({title,subtitle,children}:{title:string;subtitle:string;children?:ReactNode}) {
  return <div className="spread intro"><div><h1>{title}</h1><p>{subtitle}</p></div>{children}</div>;
}

export function Skeleton() {
  return <div className="wrap page" role="status"><span className="sr-only">Loading page</span>
    <div aria-hidden className="skeleton"><div/><div/><div/></div></div>;
}
