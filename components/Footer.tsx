import Link from "next/link";
import { Brand } from "./UI";

export default function Footer({name,brand="ADAM"}:{name:string;brand?:string}){
  return <footer className="wrap site-foot directory">
    <div><Brand name={brand}/><p>© {new Date().getFullYear()} {name}</p></div>
    <nav aria-label="Competitions"><strong>Compete</strong>
      <Link href="/hackathons">Find a hackathon</Link><Link href="/#how">Developer guide</Link>
    </nav>
    <nav aria-label="Judging"><strong>Review</strong>
      <Link href="/#evaluation">How judging works</Link><Link href="/#rewards">Test prizes</Link>
    </nav>
    <nav aria-label="Developer resources"><strong>Resources</strong>
      <Link href="/dashboard">Dashboard</Link><Link href="/#faq">Common questions</Link>
    </nav>
  </footer>;
}
