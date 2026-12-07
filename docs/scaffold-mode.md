# Scaffold mode: the generator builds the house, the model furnishes it

`build <spec> <dir> --ui <name> --scaffold` (also `scg build ... --scaffold`, and `scaffold: true` in the agent API):

- writes the app as usual (tables, migrations, routes, lists, filters, UI, stepper site, generated tests) plus **SCAFFOLD.md**, a one-page map: how to run the app and its tests, what is already done, what is not, and where things are;
- runs the gate with the style and type steps (`tsc`, `tsc (web)`, `ruff`, `mypy`, custom-export check) as **warnings**. Install, migrations, the web build and the generated tests still stop the build;
- leaves the app to its owner afterwards. Every file is plain code the model may edit; regenerating over edited files is refused by the layout check, so generate once.

Why: in the 12-app trial the model that wrote hooks inside the generator's rules was blind (no tools) and its custom code was stopped by lint and type checks. In scaffold mode it gets the plain agent's tools (run the app, curl it, run the tests) on top of a scaffold. See `trial/REPORT-hybrid.md` for the first measurement, and `trial/hybrid/` for the brief used.
