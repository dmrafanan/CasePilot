import type {Metadata} from 'next';
import './globals.css';
import './redesign.css';
export const metadata:Metadata={title:'CasePilot AI | CCIA Case Workspace',description:'Public fictional demo of CCIA-tailored intake, evidence, medical processing and attorney review workspace.',robots:{index:false,follow:false}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
