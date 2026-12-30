import { createRoot } from "react-dom/client";
import { Frame } from "./components/Frame";
import Practice from "./Practice";
import "./app/globals.css";

createRoot(document.getElementById("root")!).render(<Frame><Practice/></Frame>);
