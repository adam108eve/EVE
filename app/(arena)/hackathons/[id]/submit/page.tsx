import { getSession } from "@/lib/auth";
import { dbOne } from "@/lib/supabase-db";
import { publicEvent } from "@/lib/publicEvents";
import { notFound, redirect } from "next/navigation";
import SubmitForm from "./SubmitForm";

export const metadata = {title:"Submit project"};
export default async function SubmitPage({params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(id))notFound();
  const session=await getSession();
  const path="/hackathons/"+id;
  if(!session)redirect("/login?redirect="+encodeURIComponent(path+"/submit"));
  const [event,registration]=await Promise.all([
    publicEvent(id),
    dbOne<{submission:{title:string;submittedAt:string}|null}>("registrations",
      {userId:session.sub,hackathonId:id},"submission:submissions(title,submittedAt)"),
  ]);
  if(!event)notFound();
  if(!registration||event.status!=="LIVE")redirect(path);
  return <SubmitForm key={id} id={id} title={event.title} endAt={event.endAt} previous={registration.submission}/>;
}
