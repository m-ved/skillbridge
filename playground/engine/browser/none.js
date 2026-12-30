// Programs, folders of the system and their helpers do not exist in a browser.
// The compiler imports them for reading with Git, which the page does not use.
const none = () => { throw new Error('This does not exist in a browser'); };
export const execFile = none, spawn = none, promisify = () => none;
export default Object.freeze({ tmpdir: none, homedir: none });
