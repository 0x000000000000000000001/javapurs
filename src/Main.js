export const cliArgs = () => process.argv.slice(2);

export const exitWithCode = (code) => () => {
  process.exit(code);
};
