// Mounts the vendored editor on a served post and starts the refresh that follows its saves.

import { createRoot } from "react-dom/client";
import { Draft } from "../draft/src/client/index";
import { watchPost } from "./refresh";

const host = document.createElement("div");
document.body.append(host);
createRoot(host).render(<Draft />);
watchPost();
