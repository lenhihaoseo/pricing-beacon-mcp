import { handleRequest } from "../src/index.js";

export const GET = (request) => handleRequest(request, "/api/live-models");
export const OPTIONS = (request) => handleRequest(request, "/api/live-models");
