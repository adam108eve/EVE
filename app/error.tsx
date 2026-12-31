"use client";
import { Empty, Button } from "@/components/UI";
export default function ErrorPage({retry}:{error:unknown; retry:()=>void}){
  return <main id="main" tabIndex={-1} className="wrap page"><Empty title="This page couldn’t load">
    <p>Check your connection and retry. If you just paid or submitted a project, check your dashboard before repeating the action.</p>
    <Button onClick={retry}>Try again</Button></Empty></main>;
}
