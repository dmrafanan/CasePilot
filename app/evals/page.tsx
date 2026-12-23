import EvalsDashboard from '../evals-dashboard';

export default function Page() {
 return <main className="eval-standalone">
  <a className="text-button eval-back" href="/">CasePilot workspace</a>
  <EvalsDashboard/>
 </main>;
}
