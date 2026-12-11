/** A widget query the server refused, answered 400. In its own file so the dashboard query modules
 *  can throw it without importing `index.ts`. */
export class DashboardQueryError extends Error {
  constructor(msg: string) { super(msg); this.name = 'DashboardQueryError'; }
}
