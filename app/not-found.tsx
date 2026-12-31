import { Action, Empty } from "@/components/UI";
export default function Missing(){
  return <main id="main" tabIndex={-1} className="wrap page"><Empty title="Page unavailable"><p>This link may have changed or you may need a different account.</p><Action href="/">Go home</Action></Empty></main>;
}
