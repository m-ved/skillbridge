// There is no disk. The compiler only reads its own version, which the build puts here.
import text from './package.js';

const none = async () => { throw new Error('There is no disk in a browser'); };
export const constants = Object.freeze({ O_RDONLY: 0 });
export const readFileSync = () => text;
export default Object.freeze(Object.fromEntries(['access', 'chmod', 'lstat', 'mkdir', 'mkdtemp', 'open', 'readFile', 'readdir', 'realpath', 'rename', 'rm', 'stat', 'writeFile'].map(name => [name, none])));
