// The issue registry: every message the validators, the build and the gate print gets a code, a path, a fix and the
// book chapter that explains it. It is an additive lookup over today's message text: the validators still push plain
// strings (the retry loop and the tests depend on their exact text), and `classify` reads each one back to its code.
// That keeps this package clear of the validators other packages edit; a validator's new message needs one row here,
// and issues.test.ts fails until it has one (it scans the validators' sources for every pushed message).
//
// Order matters: the first row whose pattern matches wins, so the specific rows come before the general ones.

export type Severity = "error" | "warning" | "info";

/** One finding, the same shape on every surface (stepper style): `<path> <code>: <message>; fix: <fix>; see book <see>`. */
export type Issue = {
  code: string;
  severity: Severity;
  /** JSON path into the spec: "resources[1].stateMachine.transitions[2]"; empty when the message names no place. */
  path: string;
  message: string;
  fix?: string;
  did_you_mean?: string[];
  /** A chapter id, as `book <see>` opens it. */
  see?: string;
};

export type IssueDef = {
  code: string;
  /** Matches the message text, without a leading "- ". */
  re: RegExp;
  see: string;
  fix: string;
  /** The CLI's exit code for it; default 2 (the spec is refused). */
  exit?: number;
  /** What it usually means, for the generated `errors` chapter. */
  means?: string;
};

const NAME = String.raw`[A-Za-z][A-Za-z0-9]*`;

/** The registry. `means` is optional prose; the message pattern's tail says the rest in the generated chapter. */
export const ISSUES: readonly IssueDef[] = [
  // ---- input and shape (start-here)
  { code: "spec_not_json", re: /^The spec is not valid JSON:/, see: "start-here", fix: "return one JSON object, nothing around it" },
  { code: "spec_not_object", re: /^The spec must be a JSON object with a "resources" array\./, see: "start-here", fix: `start from { "resources": [ ... ] }` },
  { code: "resource_not_object", re: /^resources\[\d+\] must be an object\./, see: "resources", fix: "every entry of resources is an object" },
  { code: "resource_key_type", re: /^resources\[\d+\]\.\w+ must be (a string|an array)\./, see: "resources", fix: "every resource needs name and path (strings) and fields, refs, operations, filters, counters (arrays, empty allowed)" },
  { code: "optional_list_type", re: /^resources\[\d+\]\.\w+ must be an array when present\./, see: "hooks", fix: "hooks and actions are arrays" },

  // ---- table, column and id names of an existing database (adopt)
  { code: "storage_name_invalid", re: /is not a (?:table|column) name: letters, digits and _/, see: "adopt", fix: "table, column and id.column are letters, digits and _, starting with a letter or _, at most 63; the name is the database's, so rename it there or leave the key out" },
  { code: "storage_id_invalid", re: /\.id must be an object|\.id\.type must be one of|\.id\.\w+ is not a key of id/, see: "adopt", fix: `id is { "type": "text" | "uuid" | "integer", "column": "<name>" }; leave it out for a text column called id` },
  { code: "storage_table_reserved", re: /the table name ".*" is one the generated app uses itself/, see: "adopt", fix: "set \"table\" to another name, or change the path" },
  { code: "storage_table_clash", re: /are both stored in the table/, see: "adopt", fix: "give one of the resources another \"table\"" },
  { code: "storage_column_clash", re: /would be the column ".*", which is already/, see: "adopt", fix: "give the field or ref another \"column\": a table cannot hold two columns of one name" },

  // ---- ui name and options (style)
  { code: "ui_name_pattern", re: /^The --ui name .* must match/, see: "style", fix: "use lower-case letters and digits, starting with a letter" },
  { code: "ui_name_reserved", re: /^The --ui name ".*" is reserved by the stepper/, see: "style", fix: "choose a name that is not on the reserved list" },
  { code: "ui_path_reserved", re: /path "ui" is where --ui serves the UI/, see: "resources", fix: "choose another path for the resource" },
  { code: "ui_path_workspaces_reserved", re: /path "workspaces" is where --ui serves the Workspaces page/, see: "workspaces", fix: "choose another path for the resource" },
  { code: "ui_page_file_clash", re: /its UI page file would be src\/web\//, see: "resources", fix: "choose another resource name" },
  { code: "ui_shape", re: /^ui must be an object/, see: "style", fix: `ui is an object: { "kit": ..., "theme": ..., "motion": ..., "layout": ... }` },
  { code: "ui_key_unknown", re: /^ui\.\S+ is not a ui option/, see: "style", fix: "use only the ui keys the book lists" },
  { code: "ui_kit_unknown", re: /^ui\.kit must be one of/, see: "style", fix: "pick a kit from the style chapter" },
  { code: "ui_theme_unknown", re: /^ui\.theme must be one of/, see: "style", fix: "pick a theme from the style chapter" },
  { code: "ui_motion_unknown", re: /^ui\.motion must be one of/, see: "style", fix: "none, subtle or full" },
  { code: "ui_layout_unknown", re: /^ui\.layout must be one of/, see: "style", fix: "auto, sidebar or topbar" },
  { code: "ui_home_unknown", re: /^ui\.home must be one of/, see: "layout", fix: "auto, list or dashboard" },
  { code: "resource_ui_shape", re: /^\w+\.ui must be an object/, see: "layout", fix: "a resource's ui is { view?, detail?, childTabs?, icon? }" },
  { code: "resource_ui_key_unknown", re: /^\w+\.ui\.\w+ is not a resource ui option/, see: "layout", fix: "use view, detail, childTabs or icon" },
  { code: "icon_unknown", re: /: ".*" is not a Lucide icon/, see: "layout", fix: "use a kebab-case name from lucide.dev/icons, such as one did_you_mean lists, or leave icon out" },
  { code: "icon_shape", re: / must be the name of a Lucide icon/, see: "layout", fix: `icon is a string: "calendar", "shopping-cart"` },
  { code: "resource_ui_value", re: /^\w+\.ui\.(view|detail|childTabs) must be/, see: "layout", fix: "view is table or board, detail is page or sheet, childTabs is true or false" },
  { code: "resource_ui_needs", re: /^\w+\.ui\.(view|detail|childTabs) is /, see: "layout", fix: "a board needs a stateMachine and a list, a sheet a get and a list, childTabs a nestedList child and a get" },

  // ---- checks (checks)
  { code: "checks_need_ui", re: /^checks: the spec has checks, which are written into the app's stepper site/, see: "checks", fix: "build with --ui <name>, or leave checks out" },
  { code: "checks_shape", re: /^checks must be an array/, see: "checks", fix: "checks is an array of { name, description, steps }" },
  { code: "check_shape", re: /^checks\[\d+\] must be an object/, see: "checks", fix: "each check is { name, description, steps }" },
  { code: "check_name_pattern", re: /^checks\[\d+\]: name must match/, see: "checks", fix: "lower-case letters, digits and underscores, starting with a letter" },
  { code: "check_name_duplicate", re: /is already used by checks\[\d+\]; check names must be unique/, see: "checks", fix: "rename one check" },
  { code: "check_description_blank", re: /: description must be a non-empty string\./, see: "checks", fix: "say in a sentence what the check proves" },
  { code: "check_steps_size", re: /: steps must be an array of 1 to \d+ steps\./, see: "checks", fix: "1 to 50 steps per check" },
  { code: "check_step_shape", re: /: steps\[\d+\] must be an object with a string action/, see: "checks", fix: "a step is { action, description, extra? }" },
  { code: "check_step_action_type", re: /: steps\[\d+\]\.action must be a string/, see: "checks", fix: "action is the name of a stepper block" },
  { code: "check_step_description_type", re: /: steps\[\d+\]\.description must be a string\./, see: "checks", fix: "describe the step in words" },
  { code: "check_step_extra_type", re: /: steps\[\d+\]\.extra must be an object/, see: "checks", fix: "extra is an object of the block's params" },
  { code: "check_step_key_unknown", re: /: steps\[\d+\] has the key ".*"; a step has only action, description and extra\./, see: "checks", fix: "move the key into extra, or drop it" },

  // ---- resources (resources)
  { code: "resource_duplicate", re: /^Resource ".*" is declared twice\./, see: "resources", fix: "give each resource its own name" },
  { code: "path_duplicate", re: /^Path ".*" is used twice\./, see: "resources", fix: "give each resource its own path" },
  { code: "create_missing", re: /: operations must include "create"\./, see: "resources", fix: `add "create" to operations` },
  { code: "list_options_without_list", re: /: filters, sort and paginate need the "list" operation\./, see: "resources", fix: `add "list" to operations, or drop filters, sort and paginate` },
  // ---- the field kinds beyond text and numbers (field-types)
  { code: "kind_option_misplaced", re: /: (currency only applies to a money field|\w+ only applies to a tags field|values apply to a string field, or to tags)/, see: "field-types", fix: "remove the key, or give the field the type it belongs to" },
  { code: "kind_unique", re: /: a \w+ field cannot be unique;/, see: "limits", fix: "drop unique" },
  { code: "kind_limit_not_applicable", re: /: (a phone number is 7 to 20 characters; \w+ does not apply|\w+ does not apply to a datetime|a web address is at most 2048 characters)/, see: "field-types", fix: "drop the limit; the kind fixes it" },
  { code: "money_currency", re: /: a money field needs a currency, an ISO 4217 code/, see: "field-types", fix: "give the money field a currency such as EUR, USD or JPY" },
  { code: "money_amount", re: /: (\w+ must be an amount with at most|default must be an amount with at most|default .* is (below|above) (min|max))/, see: "field-types", fix: "write amounts as text or numbers with at most the currency's decimals (EUR 2, JPY 0, KWD 3)" },
  { code: "bounds_both", re: /: use either (min or exclusiveMin|max or exclusiveMax), not both\./, see: "limits", fix: "use one of the two" },
  { code: "percent_value", re: /: (\w+ must be a number with at most 2 decimals|no percentage is between|default must be a number with at most 2 decimals|default .* is outside the limits)/, see: "field-types", fix: "a percent is 0 to 100 with at most 2 decimals unless min and max say otherwise" },
  { code: "kind_default", re: /: (default must be text|default must be a web address|default must be a phone number|a datetime has no default|tags have no default)/, see: "field-types", fix: "give a valid default, or make the field optional" },
  { code: "tags_limits", re: /: (\w+ must be a whole number from|\w+ \w+ is more than|values (must be 1 to|must be non-blank|lists a tag twice|must be an array of strings))/, see: "field-types", fix: "tags take 1 to 20 distinct values, minItems 0 or more, maxItems 1 to 20" },
  { code: "filter_kind", re: /: filter ".*" is \w+; .* Leave it out of filters\./, see: "field-types", fix: "filter on a string, number, integer, boolean, date, email or percent field" },
  { code: "sort_kind", re: /: sort field ".*" is \w+, which has no order to sort by\./, see: "field-types", fix: "sort on a field that has an order" },
  { code: "filter_unknown_field", re: /: filter ".*" is not a field\./, see: "resources", fix: "filter on a field the resource has (a ref field counts)" },
  { code: "sort_unknown_field", re: /: sort field ".*" is not a field\./, see: "resources", fix: "sort on a field the resource has" },
  { code: "paginate_limits", re: /: paginate\.defaultLimit is greater than maxLimit\./, see: "resources", fix: "defaultLimit may not exceed maxLimit" },
  { code: "counter_unknown_field", re: /: counter ".*" uses unknown field/, see: "limits", fix: "a counter changes a field the resource has" },
  { code: "counter_not_integer", re: /: counter ".*" needs an integer field;/, see: "limits", fix: "make the counter's field an integer" },
  { code: "counter_duplicate", re: /: counter action ".*" is declared twice\./, see: "limits", fix: "rename one counter action" },

  // ---- attachments and CSV (attachments, csv)
  { code: "file_option_not_file", re: /: \w+ only applies to file and image fields\./, see: "attachments", fix: "make the field a file or image, or drop the key" },
  { code: "file_key_not_allowed", re: /does not apply to a \w+ field; it holds the id of an upload\./, see: "attachments", fix: "drop the key: a file field has accept and maxBytes only" },
  { code: "file_accept_shape", re: /: accept (must be a list|lists )|: accept\[\d+\]|: an image field takes only image types/, see: "attachments", fix: 'a list of content types like ["application/pdf", "image/*"]; an image takes image types only' },
  { code: "file_max_bytes", re: /: maxBytes must be a whole number of bytes/, see: "attachments", fix: "a whole number from 1 to 104857600" },
  { code: "file_not_filterable", re: /is a \w+ field; a file is not found by its id\.|cannot be sorted by the .* file field\.|a compare rule cannot use a file field\./, see: "attachments", fix: "leave file fields out of filters, sort and compare" },
  { code: "files_path_reserved", re: /the path "files" is the app's upload route/, see: "attachments", fix: "choose another path for the resource" },
  { code: "csv_shape", re: /: csv (has the key|turns nothing on|must be an object like)|: csv\.\w+ must be true or false/, see: "csv", fix: "csv is { export?, import?, exportRule?, importRule? } with export or import true" },
  { code: "csv_needs_operation", re: /: csv\.(export needs the "list"|import needs the "create") operation/, see: "csv", fix: "add list (for export) or create (for import) to operations" },
  { code: "csv_rule", re: /: csv\.(exportRule|importRule|\w+ (is for|needs))/, see: "csv", fix: "a rule is a list of roles, \"user\" or \"owner\"; it needs auth and export or import on" },
  // ---- fields (fields, limits)
  { code: "field_id_declared", re: /\.id is generated; remove it from fields\./, see: "fields", fix: "remove id from fields; every row has one" },
  { code: "field_duplicate", re: /^[A-Z]\w*\.\w+ is declared twice\./, see: "fields", fix: "declare each field once" },
  { code: "minmax_not_numeric", re: /: min\/max only apply to number or integer fields\./, see: "limits", fix: "use minLength/maxLength for text, or make the field a number" },
  { code: "guard_min_gt_max", re: /guards\[\d+\]: min is greater than max\./, see: "state-machines", fix: "min may not exceed max" },
  { code: "min_gt_max", re: /: min is greater than max\./, see: "limits", fix: "swap the bounds" },
  { code: "format_not_string", re: /: format only applies to string fields\./, see: "field-types", fix: "make the field a string, or drop format" },
  { code: "format_unknown", re: /: format must be "email" or "date"; got/, see: "field-types", fix: `format is "email" or "date"` },
  { code: "default_not_date", re: /: default must be a date written YYYY-MM-DD; got/, see: "field-types", fix: "write a real calendar day such as 2031-02-28" },
  { code: "default_and_optional", re: /: use either optional or default, not both\./, see: "limits", fix: "keep default when the request gives a starting value, else optional" },
  { code: "default_type", re: /: default must be a (string|number|integer|boolean)\./, see: "limits", fix: "give a default of the field's type" },
  { code: "unique_optional", re: /: a unique field cannot be optional\./, see: "limits", fix: "drop optional or unique" },
  { code: "unique_single_value", re: /: a unique field with values needs at least two values/, see: "limits", fix: "list at least two values, or drop unique" },
  { code: "values_not_string_field", re: /: values only apply to string fields\./, see: "field-types", fix: "make the field a string" },
  { code: "values_with_format", re: /: use either format or values, not both\./, see: "field-types", fix: "keep one of them" },
  { code: "values_shape", re: /: values must be an array of 1 to 50 distinct/, see: "field-types", fix: "1 to 50 distinct, trimmed strings" },
  { code: "value_not_string", re: /: values\[\d+\] must be a string; got/, see: "field-types", fix: "every value is a string" },
  { code: "value_blank", re: /: values\[\d+\] is blank\./, see: "field-types", fix: "remove the blank value" },
  { code: "value_whitespace", re: /: values\[\d+\] .* has leading, trailing or repeated whitespace\./, see: "field-types", fix: "trim the value and use single spaces" },
  { code: "value_duplicate", re: /: values\[\d+\] .* is listed twice\./, see: "field-types", fix: "list each value once" },
  { code: "default_not_in_values", re: /: default ".*" is not one of the values:/, see: "limits", fix: "make the default one of the values" },
  { code: "readonly_type", re: /: readOnly must be true or false\./, see: "fields", fix: "readOnly is true or false" },
  { code: "readonly_needs_default", re: /: a readOnly field needs a default/, see: "fields", fix: "give the field a default" },
  { code: "readonly_unique", re: /: a readOnly field cannot be unique\./, see: "fields", fix: "drop unique" },
  { code: "readonly_immutable", re: /: readOnly already means no client changes it; remove immutable\./, see: "fields", fix: "drop immutable" },
  { code: "name_generated", re: /: ".*" is generated; choose another name\./, see: "fields", fix: "choose another name" },
  { code: "name_taken", re: /: ".*" is already a field of .*; choose another name\./, see: "fields", fix: "choose a name no field uses" },
  { code: "name_pattern", re: /^\S+ must match \^\[a-z\]\[A-Za-z0-9\]\*\$\.$/, see: "fields", fix: "camelCase, starting with a lower-case letter" },

  // ---- relations (relations)
  { code: "ref_unknown_resource", re: /refers to unknown resource ".*"\. Known:/, see: "relations", fix: "name a resource the spec declares" },
  { code: "ref_self", re: /cannot refer to itself\./, see: "relations", fix: "refs point to another resource" },
  { code: "ref_field_in_fields", re: /is the ref field for .*; remove it from fields\./, see: "relations", fix: "remove the field; the ref adds it" },
  { code: "while_parent_shape", re: /\.whileParent must be an object \{ states, operations\? \}\./, see: "relations", fix: `whileParent is { "states": [...] }` },
  { code: "while_parent_key_unknown", re: /\.whileParent has the key ".*"; it has states and operations\./, see: "relations", fix: "only states and operations" },
  { code: "while_parent_no_sm", re: /\.whileParent: .* has no stateMachine, so it has no states to wait for\./, see: "relations", fix: "give the parent a stateMachine" },
  { code: "while_parent_states_empty", re: /\.whileParent\.states must be a non-empty array/, see: "relations", fix: "list the parent's states" },
  { code: "while_parent_unknown_state", re: /\.whileParent\.states: ".*" is not a state of/, see: "relations", fix: "use the parent's states" },
  { code: "while_parent_operations", re: /\.whileParent\.operations must be a non-empty array/, see: "relations", fix: `operations: "create", "update", "delete"` },
  { code: "children_unknown", re: /\.children: ".*" is not a resource\./, see: "relations", fix: "children names a resource the spec declares" },
  { code: "children_no_ref", re: /\.children: .* has no ref to /, see: "relations", fix: "give the child a ref to this resource" },
  { code: "children_ambiguous_ref", re: /\.children: .* has \d+ refs to .*, so which one is meant is unclear/, see: "relations", fix: "keep one ref from the child to this resource" },

  // ---- where conditions (state-machines)
  { code: "where_shape", re: /: where must be an object of field name -> condition\./, see: "state-machines", fix: `where is { "field": value }` },
  { code: "where_unknown_field", re: /: where names ".*", which is not a field of /, see: "state-machines", fix: "name a field of the child resource" },
  { code: "where_condition_shape", re: /: where\.\S+ must be a value or an object with exactly one of/, see: "state-machines", fix: `a condition is a value or one of { not | in | lt | lte | gt | gte }` },
  { code: "where_condition_key", re: /: where\.\S+ has ".*"; a condition is one of/, see: "state-machines", fix: "use not, in, lt, lte, gt or gte" },
  { code: "where_in_size", re: /: where\.\S+\.in must be an array of 1 to 50 values\./, see: "state-machines", fix: "1 to 50 values" },
  { code: "where_compare_type", re: /: where\.\S+\.\w+ compares, so .* must be a number, an integer, a percent, a money, a date or a datetime field\./, see: "state-machines", fix: "compare numbers or dates only" },
  { code: "where_value_type", re: /: where\.\S+ must be .*; got|: where\.\S+\.\w+(\[\d+\])? must be .*; got/, see: "state-machines", fix: "give a value of the field's type (one of its values for a fixed list)" },

  // ---- state machines (state-machines)
  { code: "sm_shape", re: /\.stateMachine must be an object \{ field, transitions, editable\? \}\./, see: "state-machines", fix: "stateMachine is { field, transitions }" },
  { code: "sm_field_unknown", re: /\.stateMachine\.field must name a field of /, see: "state-machines", fix: "name the status field" },
  { code: "sm_field_not_enum", re: /\.stateMachine: .* must be a string field with "values"/, see: "state-machines", fix: `the status field is a string with "values" and a "default"` },
  { code: "sm_field_readonly", re: /\.stateMachine: .* is already server-set by the state machine; remove its readOnly\./, see: "state-machines", fix: "drop readOnly" },
  { code: "sm_field_immutable", re: /\.stateMachine: .* cannot be immutable/, see: "state-machines", fix: "drop immutable" },
  { code: "sm_field_optional", re: /\.stateMachine: .* cannot be optional\./, see: "state-machines", fix: "drop optional; the default is the first state" },
  { code: "sm_editable_type", re: /\.stateMachine\.editable must be true or false\./, see: "state-machines", fix: "true or false" },
  { code: "sm_editable_needs_update", re: /\.stateMachine\.editable needs the "update" or "replace" operation\./, see: "state-machines", fix: "add update, or drop editable" },
  { code: "transition_shape", re: /\.transitions\[\d+\] must be an object \{ name, from, to/, see: "state-machines", fix: "a transition is { name, from, to, label? }" },
  { code: "transition_key_unknown", re: /\.transitions\[\d+\] has the key ".*"; a transition has/, see: "state-machines", fix: "name, from, to, label, guards, effect" },
  { code: "transition_name_pattern", re: /\.transitions\[\d+\]\.name must match/, see: "state-machines", fix: "kebab-case: lower-case letters, digits and dashes" },
  { code: "transition_name_clash", re: /\.transitions\[\d+\]: ".*" is already .*; rename the transition\./, see: "state-machines", fix: "transition names are unique among transitions, actions and counters" },
  { code: "transition_from_empty", re: /\.transitions\[\d+\]\.from must be a non-empty array of states\./, see: "state-machines", fix: "list the states it may start from" },
  { code: "transition_from_unknown_state", re: /\.transitions\[\d+\]\.from: .* is not a state of /, see: "state-machines", fix: "use the status field's values" },
  { code: "transition_to_unknown_state", re: /\.transitions\[\d+\]\.to must be one state of/, see: "state-machines", fix: "use one of the status field's values" },
  { code: "transition_label_blank", re: /\.transitions\[\d+\]\.label must be a non-empty string\./, see: "copy", fix: "write the button text, or drop label" },
  { code: "transition_effect_type", re: /\.transitions\[\d+\]\.effect must be true or false\./, see: "hooks", fix: "true or false" },
  { code: "transition_export_name", re: /\.transitions\[\d+\]: ".*" has no function name: use single dashes between words\.$/, see: "state-machines", fix: "single dashes between words" },
  { code: "transition_export_clash", re: /\.transitions\[\d+\]: ".*" would be exported as .*, the same as /, see: "state-machines", fix: "rename one transition" },
  { code: "effect_with_editable", re: /a transition with an effect cannot also be made by PATCH/, see: "state-machines", fix: "drop editable or the effect" },
  { code: "guards_not_array", re: /\.guards must be an array\./, see: "state-machines", fix: "guards is an array" },
  { code: "guard_shape", re: /\.guards\[\d+\] must be an object \{ children/, see: "state-machines", fix: "a guard is { children, where?, min?, max?, message? }" },
  { code: "guard_key_unknown", re: /\.guards\[\d+\] has the key ".*"; a guard has/, see: "state-machines", fix: "children, where, min, max, message" },
  { code: "guard_bound_type", re: /\.guards\[\d+\]\.(min|max) must be a whole number, 0 or more\./, see: "state-machines", fix: "a whole number, 0 or more" },
  { code: "guard_needs_bound", re: /\.guards\[\d+\] needs min, max or both\./, see: "state-machines", fix: "add min or max" },
  { code: "guard_message_blank", re: /\.guards\[\d+\]\.message must be a non-empty string\./, see: "copy", fix: "write a sentence the user reads, or drop message" },

  // ---- computed and aggregates (computed)
  { code: "computed_shape", re: /\.computed( must be an array of|\[\d+\] must be an object)/, see: "computed", fix: "computed is an array of { name, type, formula }" },
  { code: "computed_type", re: /\.computed\[\d+\]\.type must be "number", "integer" or "money"\./, see: "computed", fix: "number, integer or money" },
  { code: "computed_currency", re: /\.computed\[\d+\]\.currency (only applies to|".*" is not a currency)/, see: "computed", fix: "currency belongs to a money computed field and is an ISO 4217 code" },
  { code: "formula_money", re: /\.computed\[\d+\]: (a money formula|the formula uses ".*", (an amount in |a \w+ field; a money formula))/, see: "computed", fix: "add and subtract amounts, multiply an amount by a whole number, never divide" },
  { code: "formula_not_string", re: /\.computed\[\d+\]\.formula must be a string such as/, see: "computed", fix: `formula is text such as "quantity * unitPrice"` },
  { code: "formula_unknown_field", re: /\.computed\[\d+\]: the formula uses ".*", which is not a field of /, see: "computed", fix: "use the resource's own number fields" },
  { code: "formula_non_numeric_field", re: /\.computed\[\d+\]: the formula uses ".*", a \w+ field; only number and integer/, see: "computed", fix: "use number or integer fields only" },
  { code: "formula_integer_uses_number", re: /\.computed\[\d+\]: an integer formula can only use integer fields/, see: "computed", fix: "make the computed field a number" },
  { code: "formula_integer_divides", re: /\.computed\[\d+\]: an integer formula cannot divide or use decimals/, see: "computed", fix: "make the computed field a number" },
  { code: "formula_syntax", re: /\.computed\[\d+\]: the formula (?!uses)/, see: "computed", fix: "field names, numbers, + - * / and parentheses" },
  { code: "aggregate_shape", re: /\.aggregates( must be an array of|\[\d+\] must be an object)/, see: "computed", fix: "aggregates is an array of { name, op, children, field?, where? }" },
  { code: "aggregate_op", re: /\.aggregates\[\d+\]\.op must be one of/, see: "computed", fix: "count, sum, min, max or avg" },
  { code: "aggregate_count_field", re: /\.aggregates\[\d+\]: count takes no field\./, see: "computed", fix: "drop field" },
  { code: "aggregate_field_unknown", re: /\.aggregates\[\d+\]\.field must name a number field of/, see: "computed", fix: "name a number field of the child" },
  { code: "aggregate_field_not_numeric", re: /\.aggregates\[\d+\]\.field: .* is a \w+; \w+ needs a number, integer or money field\./, see: "computed", fix: "use a number, integer or money field" },

  // ---- auth and permissions (permissions)
  { code: "auth_shape", re: /^auth must be an object \{ roles, custom\?, providers\?, defaultRole\?, workspaces\? \}\./, see: "permissions", fix: "auth is { roles: [...] }" },
  { code: "auth_key_unknown", re: /^auth has the key ".*"; it has roles, custom, providers, defaultRole and workspaces\./, see: "permissions", fix: "roles, custom, providers, defaultRole and workspaces only" },
  { code: "auth_providers_shape", re: /^auth\.providers must be an array of /, see: "login", fix: `"providers": ["password"], ["google"] or both` },
  { code: "auth_provider_unknown", re: /^auth\.providers: .* is not a sign-in method/, see: "login", fix: `use "password" or "google"` },
  { code: "auth_provider_duplicate", re: /^auth\.providers: ".*" is listed twice\./, see: "login", fix: "list each sign-in method once" },
  { code: "auth_providers_and_custom", re: /^auth\.providers and auth\.custom cannot both be set/, see: "login", fix: "drop auth.custom (providers sign people in) or drop auth.providers (your own identify)" },
  { code: "auth_default_role_needs_providers", re: /^auth\.defaultRole needs auth\.providers/, see: "login", fix: `add "providers": ["password"]` },
  { code: "auth_workspaces_type", re: /^auth\.workspaces must be true or false\./, see: "workspaces", fix: "true or false" },
  { code: "auth_workspaces_needs_providers", re: /^auth\.workspaces needs auth\.providers/, see: "workspaces", fix: `add "providers": ["password"] (workspaces belong to people who signed in)` },
  { code: "audit_needs_auth", re: /^audit needs "auth" at the top of the spec/, see: "audit", fix: "add auth { roles } (the log says who did each thing) or drop audit" },
  { code: "audit_shape", re: /^audit must be true or an object \{ readers\?, resources\? \}/, see: "audit", fix: "true, or { readers, resources }" },
  { code: "audit_key_unknown", re: /^audit has the key ".*"; it has readers and resources\./, see: "audit", fix: "readers and resources only" },
  { code: "audit_readers_required", re: /^audit\.readers is required without auth\.workspaces/, see: "audit", fix: `"audit": { "readers": ["admin"] } with "admin" in auth.roles` },
  { code: "audit_readers_shape", re: /^audit\.readers must be a non-empty array of role names\./, see: "audit", fix: "a non-empty array of roles from auth.roles" },
  { code: "audit_readers_unknown", re: /^audit\.readers: .* is not a role from auth\.roles/, see: "audit", fix: "name roles of auth.roles" },
  { code: "audit_resources_shape", re: /^audit\.resources must be a non-empty array of resource names/, see: "audit", fix: "names of resources, or leave resources out for all" },
  { code: "audit_resources_unknown", re: /^audit\.resources: .* is not a resource of the spec/, see: "audit", fix: "name resources of the spec" },
  { code: "audit_path_reserved", re: /^.*: path "audit" is where GET \/audit reads the log/, see: "audit", fix: "choose another path" },
  { code: "auth_default_role_unknown", re: /^auth\.defaultRole must be one of auth\.roles/, see: "login", fix: "name a role from auth.roles" },
  { code: "auth_roles_shape", re: /^auth\.roles must be an array of up to 20 role names/, see: "permissions", fix: "an array of up to 20 names; empty is fine" },
  { code: "role_reserved_word", re: /^auth\.roles: ".*" already means something in a rule/, see: "permissions", fix: "do not name a role anyone, user or owner" },
  { code: "role_duplicate", re: /^auth\.roles: ".*" is listed twice\./, see: "permissions", fix: "list each role once" },
  { code: "role_pattern", re: /^auth\.roles: .* must match/, see: "permissions", fix: "kebab-case role names" },
  { code: "auth_custom_type", re: /^auth\.custom must be true or false\./, see: "permissions", fix: "true or false" },
  { code: "owner_needs_auth", re: /\.owner needs "auth" at the top of the spec/, see: "permissions", fix: `add "auth": { "roles": [] }` },
  { code: "permissions_need_auth", re: /\.permissions needs "auth" at the top of the spec\./, see: "permissions", fix: `add "auth": { "roles": [] }` },
  { code: "permissions_shape", re: /\.permissions must be an object with create, read, update, delete and actions\./, see: "permissions", fix: "permissions is { create, read, update, delete, actions }" },
  { code: "permissions_key_unknown", re: /\.permissions has the key ".*"; it has create, read/, see: "permissions", fix: "create, read, update, delete, actions" },
  { code: "rule_empty", re: /must be a non-empty array of "anyone", "user", "owner" or role names\./, see: "permissions", fix: `a rule is a list such as ["user"]` },
  { code: "rule_word_type", re: /\.permissions\S*: .* is not a string\./, see: "permissions", fix: "rule words are strings" },
  { code: "rule_owner_without_owner", re: /: "owner" needs the resource's "owner" field/, see: "permissions", fix: `declare "owner": "<name>" on the resource, or drop "owner"` },
  { code: "rule_owner_on_create", re: /: "owner" cannot apply to create/, see: "permissions", fix: `use "user" or roles for create` },
  { code: "rule_unknown_word", re: /: .* is not "anyone", "user", "owner" or a role from auth\.roles/, see: "permissions", fix: "name the role in auth.roles, or use one of the three words" },
  { code: "create_open_with_owner", re: /\.create: the row's owner is the caller, so create cannot be open to "anyone"/, see: "permissions", fix: `use ["user"] or roles` },
  { code: "permissions_actions_shape", re: /\.permissions\.actions must be an object of action name -> rule\./, see: "permissions", fix: `actions is { "<transition>": ["role"] }` },
  { code: "permissions_action_unknown", re: /\.permissions\.actions: ".*" is not a transition, action or counter of/, see: "permissions", fix: "name a transition, action or counter of this resource" },
  { code: "owner_without_permissions", re: /: an owner without permissions protects nothing/, see: "permissions", fix: "add the permissions the message suggests" },

  // ---- jobs and webhooks (jobs-webhooks)
  { code: "jobs_shape", re: /^jobs must be an array of/, see: "jobs-webhooks", fix: "jobs is an array of { name, every, transition | custom }" },
  { code: "job_shape", re: /^jobs\[\d+\] must be an object/, see: "jobs-webhooks", fix: "a job is { name, every, transition | custom }" },
  { code: "job_key_unknown", re: /^jobs\[\d+\] has the key ".*"; a job has/, see: "jobs-webhooks", fix: "name, every, transition, custom" },
  { code: "job_name_pattern", re: /^jobs\[\d+\]\.name must match/, see: "jobs-webhooks", fix: "kebab-case" },
  { code: "job_name_duplicate", re: /^jobs\[\d+\]: the job name ".*" is used twice\./, see: "jobs-webhooks", fix: "rename one job" },
  { code: "job_export_name", re: /^jobs\[\d+\]: ".*" would be exported as .*, which cannot be a function name/, see: "jobs-webhooks", fix: "rename the job" },
  { code: "job_every", re: /^jobs\[\d+\]\.every must be a duration/, see: "jobs-webhooks", fix: `"30s", "5m", "1h" or "1d", from 1s to 7d` },
  { code: "job_kind", re: /^jobs\[\d+\] needs exactly one of transition and "custom": true\./, see: "jobs-webhooks", fix: "give either a transition or custom: true" },
  { code: "job_custom_type", re: /^jobs\[\d+\]\.custom must be true or false\./, see: "jobs-webhooks", fix: "true or false" },
  { code: "job_transition_shape", re: /^jobs\[\d+\]\.transition must be an object/, see: "jobs-webhooks", fix: "transition is { resource, name, where? }" },
  { code: "job_resource_unknown", re: /^jobs\[\d+\]\.transition\.resource must name a resource\./, see: "jobs-webhooks", fix: "name a resource of the spec" },
  { code: "job_transition_unknown", re: /^jobs\[\d+\]\.transition\.name must be a transition of/, see: "jobs-webhooks", fix: "name a transition of that resource" },
  { code: "job_transition_key_unknown", re: /^jobs\[\d+\]\.transition has the key ".*"; it has resource, name and where\./, see: "jobs-webhooks", fix: "resource, name, where" },
  { code: "webhooks_shape", re: /^webhooks must be an array of/, see: "jobs-webhooks", fix: "webhooks is an array of { name, urlEnv, events }" },
  { code: "webhook_shape", re: /^webhooks\[\d+\] must be an object/, see: "jobs-webhooks", fix: "a webhook is { name, urlEnv, events }" },
  { code: "webhook_key_unknown", re: /^webhooks\[\d+\] has the key ".*"; a webhook has/, see: "jobs-webhooks", fix: "name, urlEnv, events" },
  { code: "webhook_name_pattern", re: /^webhooks\[\d+\]\.name must match/, see: "jobs-webhooks", fix: "kebab-case" },
  { code: "webhook_name_duplicate", re: /^webhooks\[\d+\]: the webhook name ".*" is used twice\./, see: "jobs-webhooks", fix: "rename one webhook" },
  { code: "webhook_url_env", re: /^webhooks\[\d+\]\.urlEnv must name an environment variable/, see: "jobs-webhooks", fix: "an UPPER_SNAKE environment variable name" },
  { code: "webhook_events_size", re: /^webhooks\[\d+\]\.events must be an array of 1 to 50 events/, see: "jobs-webhooks", fix: `1 to 50 events such as "Order.created"` },
  { code: "webhook_event_format", re: /^webhooks\[\d+\]\.events\[\d+\] must be "<Resource>\.<event>"/, see: "jobs-webhooks", fix: `"<Resource>.<event>" with a resource of the spec` },
  { code: "webhook_event_unknown", re: /^webhooks\[\d+\]\.events\[\d+\]: .* has no event ".*"; it has/, see: "jobs-webhooks", fix: "created, updated, deleted, or a transition or action name" },

  // ---- hooks and actions (hooks)
  { code: "hooks_shape", re: /: hooks must be an array of hook names\./, see: "hooks", fix: "hooks is an array of hook names" },
  { code: "actions_shape", re: /: actions must be an array of \{ name, label\? \}\./, see: "hooks", fix: "actions is an array of { name, label? }" },
  { code: "hook_unknown", re: /: hook .* is not a hook\. Hooks:/, see: "hooks", fix: "use one of the listed hook names" },
  { code: "hook_duplicate", re: /: hook ".*" is listed twice\./, see: "hooks", fix: "list each hook once" },
  { code: "hook_never_runs", re: /: hook ".*" would never run:/, see: "hooks", fix: "add the operation the hook belongs to, or drop the hook" },
  { code: "hooksets_shape", re: /: hookSets must be an array of field names\./, see: "hooks", fix: `hookSets is an array of field names, such as ["status"]` },
  { code: "hooksets_without_hook", re: /: hookSets names the fields a hook sets, but the resource has no /, see: "hooks", fix: "add a beforeCreate, afterCreate, beforeUpdate or afterUpdate hook, or remove hookSets" },
  { code: "hooksets_unknown_field", re: /: hookSets names .*, which is not a field\./, see: "hooks", fix: "name a field of the resource (the message lists them)" },
  { code: "hooksets_duplicate", re: /: hookSets lists ".*" twice\./, see: "hooks", fix: "list each field once" },
  { code: "action_shape", re: /: actions\[\d+\] must be an object with a string "name"/, see: "hooks", fix: "an action is { name, label? }" },
  { code: "action_label_type", re: /: action ".*": label must be a string\./, see: "hooks", fix: "label is text" },
  { code: "action_name_pattern", re: /: action name .* must match /, see: "hooks", fix: "lower-case letters, digits and dashes" },
  { code: "action_duplicate", re: /: action ".*" is declared twice\./, see: "hooks", fix: "rename one action" },
  { code: "action_route_clash", re: /: action ".*" clashes with /, see: "hooks", fix: "rename the action" },
  { code: "action_export_name", re: /: action name .* has no function name: use single dashes between words and no dash at the end\./, see: "hooks", fix: "single dashes between words" },
  { code: "action_export_clash", re: /: actions ".*" and ".*" would both be exported as /, see: "hooks", fix: "rename one action" },

  // ---- build (backends, patches)
  { code: "backend_unsupported_feature", re: /^The .* backend does not render /, see: "backends", fix: "drop the feature, or build with the backend the message names" },
  { code: "vendor_tarball", re: /^The panel-frame-ui tarball /, see: "errors", fix: "an operator issue (PFU_TARBALL); not the spec" },
  { code: "regen_hand_edit", re: /was edited since the last generation/, see: "patches", fix: "move the change into a custom file, list the path in .codegen-keep, or pass --force", exit: 4 },
  { code: "regen_first_generation", re: /so this is a first generation into a used folder/, see: "patches", fix: "generate into a new folder, or list the path in .codegen-keep", exit: 4 },
  { code: "regen_unlisted_file", re: /exists but .* does not list it/, see: "patches", fix: "remove or rename it, or list it in .codegen-keep", exit: 4 },
  { code: "regen_manifest_bad", re: /^\S+ .*: fix it or remove it/, see: "patches", fix: "fix or remove the file", exit: 4 },
  { code: "layout_edited", re: /is a generated file and was edited by hand\./, see: "patches", fix: "change the spec, move the code to a custom file, or list the path in .codegen-keep", exit: 5 },
  { code: "layout_missing", re: /is a generated file and is missing\./, see: "patches", fix: "generate again", exit: 5 },
  { code: "layout_stray", re: /is not generated, not a .* file and not in /, see: "patches", fix: "remove it, rename it to the custom pattern, or list it", exit: 5 },

  // ---- rules between rows (business-rules)
  { code: "rule_field_unknown", re: /(?:: "[^"]*" is not a field of \w+\. Fields:|must name a (?:number |text )?field of \w+(?: \(.*\))?; got |is set by the server, so .* cannot be about it|: "[^"]*" is listed twice\.)/, see: "business-rules", fix: "name fields of the resource that a client sends (not computed, read-only, state or owner fields), each once" },
  { code: "unique_rule_invalid", re: /(?:\.unique has \d+ rules|must be an array of field lists or|must be an array of field names or an object \{ fields|one field is unique with "unique": true|ignoreCase: none of .* is a text field|ignoreCase must be true or false|where cannot use "today"|\.name must match|\.name: ".*" is used twice)/, see: "business-rules", fix: "unique is a list of rules: [\"a\", \"b\"] or { fields, where?, ignoreCase?, name?, message? }; one field alone is unique: true on the field; where cannot use today" },
  { code: "no_overlap_invalid", re: /(?:\.noOverlap has \d+ rules|must be an object \{ start, end|so a client cannot choose the interval|so a row may have no interval|an interval is between two of them|start and end are both|must be the same kind of value|is the interval itself|a scope is a ref, a text or a value from a list)/, see: "business-rules", fix: "noOverlap is { start, end, per?, where?, message? }: start and end are two required fields of one kind (dates or numbers), per names the scope" },
  { code: "number_rule_invalid", re: /(?:must be text like "CT-|\.pattern: |pattern is \d+ characters|the pattern has no year|resetYearly must be|must be a plain text field \(no format, no values\)|the server sets the number and keeps it unique)/, see: "business-rules", fix: "number is { field, pattern, resetYearly? }: a plain text field, a pattern like CT-{YYYY}-{NNNN} with one counter, a year when resetYearly" },
  { code: "capacity_rule_invalid", re: /(?:\.capacity has \d+ rules|\.capacity must be an array|must be an object \{ per, max|use sum or each, not both|group by a ref, a text or a value from a list|needs a number or integer field|\.max must be 0 or more|\.max counts rows|\.max\.parent: |\.max must be a number, or|\.each: .* is set by the server)/, see: "business-rules", fix: "capacity is { per, max, sum? or each?, where?, message? }: max is a number or { parent: <number field of the parent> }, and then per is the ref to the parent" },
  { code: "monotonic_rule_invalid", re: /(?:\.monotonic has \d+ rules|\.monotonic must be an array|must be an object \{ field, per|so a client cannot break the rule|must be a number, an integer, a date or a datetime field|which these rules do not read|leave by out for the order|\.by is the field itself|\.strict must be true or false)/, see: "business-rules", fix: "monotonic is { field, per?, by?, strict?, message? }: field and by are numbers, dates or datetimes a client sends" },
  { code: "archive_invalid", re: /^[A-Z]\w*(\.archive must|: "archivedAt" is the archive's|: archive: true gives)/, see: "business-rules", fix: "archive is true or false; do not name a field archivedAt or a transition, action or counter archive or restore" },
  { code: "ignore_case_invalid", re: /^[A-Z]\w*\.\w+: ignoreCase /, see: "business-rules", fix: "ignoreCase goes with unique: true on a text field" },
  { code: "user_field_invalid", re: /^[A-Z]\w*\.\w+: (user |user: true|add ".*" to the resource's filters)/, see: "business-rules", fix: "user: true needs auth, a plain text field, and the field in the resource's filters" },
];

/** The gate's steps, by the name `GATE FAILED (<step>)` carries, with the code each gets and its usual cause. */
export const GATE_STEPS: readonly { step: string; code: string; backend: "typescript" | "python" | "both"; cause: string; fix: string }[] = [
  { step: "custom exports", code: "gate_custom_exports", backend: "both", cause: "a custom file exports a handler the spec does not declare, or lacks one it does", fix: "fix the spec first (it often forgot an action), then the file" },
  { step: "npm install", code: "gate_npm_install", backend: "both", cause: "network or toolchain", fix: "an operator issue; do not change the spec" },
  { step: "pip install", code: "gate_pip_install", backend: "python", cause: "network or toolchain", fix: "an operator issue; do not change the spec" },
  { step: "python venv", code: "gate_python_venv", backend: "python", cause: "no Python 3.13 interpreter", fix: "an operator issue: set CODEGEN_PYTHON" },
  { step: "drizzle-kit", code: "gate_drizzle_kit", backend: "typescript", cause: "a migration could not be generated", fix: "rename back; safe renames are a later phase" },
  { step: "alembic", code: "gate_alembic", backend: "python", cause: "a migration could not be generated", fix: "rename back; safe renames are a later phase" },
  { step: "tsc", code: "gate_tsc", backend: "typescript", cause: "a type error, almost always in your custom file", fix: "read the first error; fix the file, not the spec" },
  { step: "tsc (web)", code: "gate_tsc_web", backend: "typescript", cause: "a type error in the UI or a custom file", fix: "read the first error" },
  { step: "mypy", code: "gate_mypy", backend: "python", cause: "a type error, almost always in your custom file", fix: "read the first error; fix the file, not the spec" },
  { step: "ruff", code: "gate_ruff", backend: "python", cause: "a lint error, almost always in your custom file", fix: "read the first error; fix the file" },
  { step: "vite build", code: "gate_vite_build", backend: "both", cause: "the UI did not bundle", fix: "a generator bug: report it" },
  { step: "generated tests", code: "gate_generated_tests", backend: "typescript", cause: "a generated test fails; usually a hook changes what the spec promises (a default, a status)", fix: "move the rule into the spec (a transition effect), or see lint hook_overrides_default" },
  { step: "web tests", code: "gate_web_tests", backend: "python", cause: "a generated UI test fails", fix: "read the first failure" },
  { step: "pytest", code: "gate_pytest", backend: "python", cause: "a generated test fails; usually a hook changes what the spec promises", fix: "move the rule into the spec, or see lint hook_overrides_default" },
  { step: "stepper validate", code: "gate_stepper_validate", backend: "both", cause: "the stepper could not run", fix: "an operator issue: STEPPER_DIR, STEPPER_PYTHON" },
];

/** The whole code list: validator codes, then gate codes, then each stepper pass-through is dynamic and not listed. */
export const ISSUE_CODES: readonly string[] = [...ISSUES.map((i) => i.code), ...GATE_STEPS.map((g) => g.code), "model_build_failed", "spec_invalid"];

const BY_CODE = new Map<string, IssueDef>(ISSUES.map((i) => [i.code, i]));

/** The registry row for a code, or undefined. */
export function issueDef(code: string): IssueDef | undefined {
  return BY_CODE.get(code);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The JSON path a message points at, read off its leading name: `Order.stateMachine.transitions[0].from: ...` is
 * `resources[1].stateMachine.transitions[0].from`; `Order.total: ...` is `resources[1].fields[2]` when `total` is a
 * field; `jobs[0].every ...` is itself. Best effort: "" when the message names no place.
 */
export function pathOf(spec: unknown, message: string): string {
  const direct = /^((?:jobs|webhooks|checks|resources)\[\d+\](?:\.[A-Za-z]\w*|\[\d+\])*|auth(?:\.\w+)?|ui(?:\.\w+)?)(?=[\s:;.,]|$)/.exec(message);
  if (direct && !/^The /.test(message)) return direct[1]!.replace(/\.$/, "");
  const resources = isObject(spec) && Array.isArray(spec.resources) ? spec.resources : [];
  const m = new RegExp(`^(${NAME})(?:\\.refs (${NAME})\\.whileParent|\\.([\\w.\\[\\]]+?))?(?=[:\\s]|$)`).exec(message);
  if (!m) return "";
  const k = resources.findIndex((r) => isObject(r) && r.name === m[1]);
  if (k < 0) return "";
  const base = `resources[${k}]`;
  const res = resources[k] as Record<string, unknown>;
  if (m[2]) {
    const j = (Array.isArray(res.refs) ? res.refs : []).findIndex((r) => isObject(r) && r.field === m[2]);
    return j < 0 ? `${base}.refs` : `${base}.refs[${j}].whileParent`;
  }
  const rest = m[3];
  if (!rest) return base;
  const head = rest.split(/[.\[]/)[0]!;
  if (["stateMachine", "computed", "aggregates", "permissions", "owner", "hooks", "actions", "counters", "paginate", "sort"].includes(head)) return `${base}.${rest.replace(/\.$/, "")}`;
  const fields = Array.isArray(res.fields) ? res.fields : [];
  const j = fields.findIndex((f) => isObject(f) && f.name === head);
  return j < 0 ? base : `${base}.fields[${j}]`;
}

/** The stepper's own issue lines inside a check: `checks[0] "name": <path> <code>: <message>; fix: ...; see book <see>`. */
const STEPPER_LINE = /^(checks\[\d+\]) ".*?": (?:(\S+) )?([a-z_]+): /;

/**
 * Reads one validator, build or gate message back to an Issue (severity error). A message no row knows becomes
 * `spec_invalid` with the text unchanged, so nothing is lost; issues.test.ts keeps that from happening to a real one.
 */
export function classify(message: string, spec?: unknown): Issue {
  const text = message.replace(/^- /, "");
  const stepper = STEPPER_LINE.exec(text);
  if (stepper) {
    const see = /; see book (\S+)\s*$/.exec(text)?.[1];
    const fix = /; fix: (.*?)(?:; see book \S+)?\s*$/.exec(text)?.[1];
    return { code: stepper[3]!, severity: "error", path: stepper[1]!, message: text, fix, see: see ? `stepper:${see}` : "checks" };
  }
  const gate = /^GATE FAILED \((.+?)\)/.exec(text);
  if (gate) {
    const g = GATE_STEPS.find((s) => s.step === gate[1]);
    return { code: g?.code ?? "gate_failed", severity: "error", path: "", message: text, fix: g?.fix, see: "errors" };
  }
  for (const def of ISSUES) {
    if (def.re.test(text)) return { code: def.code, severity: "error", path: pathOf(spec, text), message: text, fix: def.fix, see: def.see };
  }
  return { code: "spec_invalid", severity: "error", path: pathOf(spec, text), message: text, see: "errors" };
}

/** An issue as one line, the stepper's shape: `- <severity> <path> <code>: <message>; fix: <fix>; see book <see>`. */
export function issueLine(i: Issue): string {
  return `- ${i.severity} ${i.path ? `${i.path} ` : ""}${i.code}: ${i.message}${i.fix ? `; fix: ${i.fix}` : ""}${i.see ? `; see book ${i.see}` : ""}`;
}
