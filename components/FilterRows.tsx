"use client";

import { Children, useState } from "react";
import { Search, Options, Pages } from "./Controls";

export default function FilterRows({rows,children,label}:{rows:{text:string;state:string}[];children:React.ReactNode;label:string}){
  const [query,setQuery]=useState("");
  const [status,setStatus]=useState("All");
  const [page,setPage]=useState(1);
  const matches=Children.toArray(children).filter((_,index)=>{
    const row=rows[index];
    return row&&row.text.toLowerCase().includes(query.trim().toLowerCase())&&(status==="All"||status===row.state);
  });
  const count=Math.ceil(matches.length/10);
  const current=Math.min(page,count||1);
  return <>
    <div className="spread px-4 py-3">
      <Search label={label} value={query} onChange={value=>{setQuery(value);setPage(1)}}/>
      <Options label="Filter by status" value={status} options={Array.from(new Set(["All",...rows.map(row=>row.state),status]))} onChange={value=>{setStatus(value);setPage(1)}}/>
    </div>
    {matches.length?<div className="divide-y divide-gray-800">{matches.slice((current-1)*10,current*10)}</div>:
      <p role="status" className="p-5 text-gray-400">No matches. Change your search or filter.</p>}
    <Pages page={current} count={count} onPage={setPage}/>
  </>;
}
