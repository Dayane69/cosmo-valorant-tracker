import { waitUntil } from "@vercel/functions";
import { createApi } from "../server/routes.mjs";

const handle = createApi();
const run = (req) => handle(req, waitUntil);
export { run as GET, run as POST, run as PUT, run as DELETE };
