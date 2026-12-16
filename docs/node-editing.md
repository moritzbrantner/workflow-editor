# Node face and inspector responsibilities

Decision Atlas 5.6 (owner choice A): frequent settings are edited directly on the node, and
advanced or precision settings live in the inspector. Both entry points use the same document
mutations, validation and undo history. A field has one primary editor; the inspector does not
repeat a frequent node control without a reason.

| Field                                                       | On the node (frequent)                                           | In the inspector (advanced/precision)                       |
| ----------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------- |
| Label                                                       | Inline rename (double-click or node menu **Rename**)             | **Label** field, which is also keyboard-reachable           |
| JSON source value (`json.string`/`number`/`boolean`/`null`) | Value control in the body or the minimized header                | —                                                           |
| Dynamic ports (object/array/decomposition)                  | Port names, expression editor and add/remove actions on the node | —                                                           |
| Iteration bound, state type, stop                           | Summary in the package label                                     | Bound, state type and result contract fields                |
| Position                                                    | Drag, or Shift+Arrow / Alt+Shift+Arrow                           | Exact **X** / **Y**                                         |
| Description, category, kind, status                         | — (not on the node face)                                         | Description, category, read-only kind, status               |
| Nested workflow                                             | Node menu **Open workflow**                                      | Workflow document, recursion depth, interface and port sync |
| Delete                                                      | Node menu and the Delete shortcut                                | —                                                           |
| Persistence, other schema fields, port payloads             | —                                                                | Their inspector sections                                    |

### Put a setting on a port row

Bind a number, boolean or select field to one existing input or output in the template. For example, a group with a radius input can use this inspector field.

```ts
{ path: "radius", label: "Radius", kind: "number", min: 0.001, inlinePort: { direction: "input", id: "radius" } }
```

Use `integer: true` for counts. Each row accepts one field. The template registry checks port references and duplicates. Enter or blur commits a number, Escape cancels it, and checkboxes and choices commit immediately. These edits use the same schema and undo history as the inspector. A connected input shows the socket and keeps its default until disconnected. Use the inspector for precision edits and advanced fields.

![Editing the qualification threshold on Score lead](review/docked-library/inline-score.png)

### Collapsing and connecting nodes

Use the chevron beside the title to collapse or expand a node. A side with one socket keeps its direct connection target. A number on the edge shows how many sockets are available on that side. Hover, tap or press Enter on the number to open the list. Drag a wire over the number and release on a named socket, or choose the socket with the keyboard. Escape dismisses the list. Each connection still stores its individual port ID.

Shift-click another node title to extend a selection. Use Ctrl+G (Cmd+G on macOS) to group the selection. Collapse and expand the group from its header. Add Shift to the grouping shortcut to ungroup.

### Visible node information

The node face shows only what changes the next action: the label, an authored eyebrow or package
label, runtime status from an execution overlay (idle nodes draw no status dot), ports and the
node's own editors. Description, category and kind are shown in the inspector instead.
`toUiWorkflowBuilderNodes` leaves the description off the canvas node, and
`fromUiWorkflowBuilderNodes` restores it from the document node. The workbench hides the
category/kind chip with graph-editor's `showNodeCategory={false}`; kind and category stay on the
canvas node because node geometry depends on them.

## Canvas gestures

graph-editor's `GraphCanvas` owns generic gestures. That covers node and group drag, drag
ownership inside nodes, marquee selection, connecting, rewiring, keyboard navigation and
connection-target validation. Its status region for refused connections is turned off
(`showConnectionRejectionStatus={false}`); `onConnectionReject` sends the workflow's own reason to
the workbench announcer instead. Workflow Editor supplies only workflow semantics. These are
`isConnectionValid` (memoized: it runs once per candidate port), port-snap positions, group drag
sets and the node and port content.

Controls on a node face (JSON values, the object expression, port names, add/remove actions) do not
stop events. A press on them selects the node through `GraphCanvas`. Being form controls in a
consumer slot, they never start a node drag (graph-editor#46). Port-name editors cover the label and
type of their compact port row (graph-editor#47); the socket at the outer edge stays a drop target.

Some generic handlers still live in `src/react/workbench-canvas-interactions.ts`. They keep the
current workflow defaults until graph-editor provides them:

| Workflow default                                                 | GraphCanvas today                   | Waits for              |
| ---------------------------------------------------------------- | ----------------------------------- | ---------------------- |
| Plain wheel pans horizontally, Shift+wheel vertically            | ignored                             | graph-editor#191       |
| Ctrl/Cmd+wheel zooms continuously around the pointer             | zooms in fixed 10% steps            | graph-editor#191       |
| Background drag keeps panning outside the canvas; one-finger pan | drag ends at the edge; no touch pan | graph-editor#178, #179 |
| Clicking the empty canvas clears the selection                   | keeps the selection                 | graph-editor#177       |
| Ctrl/Cmd-click on a node title toggles it once                   | the press is handled twice          | graph-editor#176       |

The wheel mapping is an intentional input-profile difference from the Graph Editor workbench. The
other rows compensate for graph-editor defects and go away when they are fixed.
