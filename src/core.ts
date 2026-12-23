// Public entry point `@moritzbrantner/workflow-editor/core`: re-exports only. Each `core-*` module owns
// its rules; core modules import each other directly and never this file.

export type { WorkflowEditorDocumentContext } from "./core-context";
export type {
  WorkflowEditorGraphIndex,
  WorkflowEditorIndexedEdge,
  WorkflowEditorIndexedNode,
  WorkflowEditorSubgraph,
} from "./graph-index";
export { createWorkflowEditorGraphIndex } from "./graph-index";
export { createWorkflowEditorDocumentContext } from "./core-context";
export type {
  WorkflowEditorArrayConstructorInputOptions,
  WorkflowEditorArrayConstructorItem,
  WorkflowEditorCompositionBoundary,
  WorkflowEditorConnectionInput,
  WorkflowEditorConnectionInvalidReason,
  WorkflowEditorConnectionValidationOptions,
  WorkflowEditorConnectionValidity,
  WorkflowEditorDocument,
  WorkflowEditorDocumentDiagnostic,
  WorkflowEditorDocumentDiagnosticCode,
  WorkflowEditorDiagnosticSeverity,
  WorkflowEditorDocumentNormalizationOptions,
  WorkflowEditorDocumentNormalizationResult,
  WorkflowEditorDocumentValidationOptions,
  WorkflowEditorValidationPolicy,
  WorkflowEditorEdge,
  WorkflowEditorGroup,
  WorkflowEditorNode,
  WorkflowEditorNodeComposition,
  WorkflowEditorNodePersistence,
  WorkflowEditorNodeTemplate,
  WorkflowEditorObjectConstructorExpressionEntry,
  WorkflowEditorObjectConstructorExpressionDiagnostic,
  WorkflowEditorObjectConstructorInputOptions,
  WorkflowEditorObjectConstructorProperty,
  WorkflowEditorObjectConstructorSchema,
  WorkflowEditorObjectDecompositionOutputOptions,
  WorkflowEditorObjectDecompositionProperty,
  WorkflowEditorPort,
  WorkflowEditorPortCardinality,
  WorkflowEditorPortDefaultValue,
  WorkflowEditorPortPayload,
  WorkflowEditorPortPayloadMode,
  WorkflowEditorPortProperty,
  WorkflowEditorPortType,
  WorkflowEditorSelection,
  WorkflowEditorSelectionItem,
  WorkflowEditorSelectionState,
  WorkflowEditorTypeDefinition,
  WorkflowEditorTypeDiagnostic,
  WorkflowEditorTypeValidationOptions,
  WorkflowEditorViewport,
  WorkflowEditorWorkflowReference,
} from "./core-types";
export { workflowEditorPortTypeSource } from "./core-type-source";
export {
  createWorkflowEditorIterationNode,
  formatWorkflowEditorIterationSummary,
  isWorkflowEditorIterationNode,
  updateWorkflowEditorIterationBound,
  updateWorkflowEditorIterationStateType,
  validateWorkflowEditorIterationNode,
  workflowEditorIterationBound,
  workflowEditorIterationMeasurements,
  syncWorkflowEditorIterationResultPort,
  isWorkflowEditorIterationMeasurementBoundary,
  workflowEditorIterationNodeKind,
  workflowEditorIterationResultType,
  type WorkflowEditorCreateIterationNodeOptions,
  type WorkflowEditorIterationConfig,
  type WorkflowEditorIterationDiagnostic,
  type WorkflowEditorIterationDiagnosticCode,
} from "./core-iteration";
export {
  findWorkflowEditorIterationBodyNode,
  getWorkflowEditorIterationBodyDocument,
  setWorkflowEditorIterationBodyDocument,
  updateWorkflowEditorIterationBoundaries,
  type WorkflowEditorIterationBodyPath,
  type WorkflowEditorIterationBoundaries,
} from "./core-iteration-body";
export {
  getWorkflowEditorNestedTarget,
  resolveWorkflowEditorEmbeddedView,
  type WorkflowEditorEmbeddedView,
  type WorkflowEditorNestedTarget,
} from "./core-embedded-views";
export {
  findWorkflowEditorPortPayloadMismatch,
  formatWorkflowEditorPortPayload,
  isWorkflowEditorPortPayloadLike,
  workflowEditorPortPayloadMode,
  type WorkflowEditorPortPayloadMismatch,
} from "./core-payload";
export {
  defaultWorkflowEditorNodeTemplates,
  workflowEditorCollectionNodeTemplates,
  workflowEditorControlFlowNodeTemplates,
  workflowEditorJsonNodeTemplates,
} from "./core-templates";
export {
  createWorkflowEditorNodeTemplateRegistry,
  type WorkflowEditorCompatibleTemplate,
  type WorkflowEditorNodeTemplateDiagnostic,
  type WorkflowEditorNodeTemplateDiagnosticCode,
  type WorkflowEditorNodeTemplateRegistry,
  type WorkflowEditorNodeTemplateRegistryEntry,
} from "./core-template-registry";
export {
  bridgeWorkflowEditorConnection,
  findWorkflowEditorConnectionBridgePorts,
  findWorkflowEditorConnectionBridges,
  type WorkflowEditorConnectionBridge,
  type WorkflowEditorConnectionBridgeCandidate,
  type WorkflowEditorConnectionBridgeOptions,
  type WorkflowEditorConnectionBridgePortMatch,
  type WorkflowEditorConnectionBridgePorts,
  type WorkflowEditorConnectionBridgeResult,
} from "./core-connection-bridges";
export {
  createWorkflowEditorTriggerDeployment,
  isWorkflowEditorCronExpression,
  normalizeWorkflowEditorTriggers,
  toWorkflowEditorEngineTriggerInputs,
  validateWorkflowEditorTriggers,
  type WorkflowEditorEngineTriggerInput,
  type WorkflowEditorTrigger,
  type WorkflowEditorTriggerActivationRequest,
  type WorkflowEditorTriggerBinding,
  type WorkflowEditorTriggerDeployment,
  type WorkflowEditorTriggerDiagnostic,
  type WorkflowEditorTriggerInspectionRequest,
  type WorkflowEditorTriggerStatus,
  type WorkflowEditorTriggerType,
  type WorkflowEditorTriggerValidationContext,
} from "./core-triggers";
export {
  areWorkflowEditorTemplateRevisionsCompatible,
  createWorkflowEditorSharedTemplateRevision,
  detachWorkflowEditorLinkedNode,
  isWorkflowEditorPaletteTemplate,
  latestWorkflowEditorSharedTemplates,
  listWorkflowEditorLinkedInstances,
  listWorkflowEditorSharedTemplateRevisions,
  planWorkflowEditorLinkedTemplateUpgrade,
  resolveWorkflowEditorLinkedNodes,
  resolveWorkflowEditorLinkedTemplate,
  upgradeWorkflowEditorLinkedNode,
  workflowEditorSharedTemplateId,
  type WorkflowEditorLinkedTemplateDiagnostic,
  type WorkflowEditorLinkedTemplateRef,
  type WorkflowEditorLinkedTemplateResolution,
  type WorkflowEditorLinkedTemplateUpgradePlan,
  type WorkflowEditorSharedTemplateIdentity,
} from "./core-linked-templates";
export {
  extractWorkflowEditorTypeDeclarations,
  mergeWorkflowEditorTypeDeclarations,
} from "./core-template-declarations";
export {
  getWorkflowEditorInputDeclarations,
  resolveWorkflowEditorInputValues,
  validateWorkflowEditorInputValues,
  type WorkflowEditorInputDeclaration,
  type WorkflowEditorInputDiagnostic,
  type WorkflowEditorInputProfile,
} from "./core-workflow-inputs";
export {
  addWorkflowEditorOutput,
  getWorkflowEditorOutputDeclarations,
  getWorkflowEditorOutputResults,
  isWorkflowExecutionArtifact,
  readWorkflowExecutionArtifact,
  removeWorkflowEditorOutput,
  validateWorkflowEditorOutputDraft,
  type WorkflowEditorOutputDeclaration,
  type WorkflowEditorOutputResult,
  type WorkflowEditorRunValue,
  type WorkflowEditorValueTypeCheck,
  type WorkflowExecutionArtifactReader,
} from "./core-workflow-outputs";
export {
  getWorkflowEditorWorkflowInterface,
  syncWorkflowEditorReferenceInterface,
  workflowEditorReferenceMatchesInterface,
  type WorkflowEditorWorkflowInterface,
} from "./core-workflow-interface";
export {
  compileWorkflowEditorHumanTask,
  isWorkflowEditorHumanTaskNode,
  validateWorkflowEditorHumanTaskResponse,
  workflowEditorHumanApprovalKind,
  workflowEditorHumanInputKind,
  workflowEditorHumanTaskNodeTemplates,
  type CompiledWorkflowHumanTask,
  type WorkflowEditorHumanApprovalResponse,
  type WorkflowEditorHumanInputResponse,
  type WorkflowEditorHumanTaskDiagnostic,
} from "./core-human-tasks";
export {
  diffWorkflowEditorDocuments,
  isWorkflowEditorSecretLikePath,
  workflowEditorDiffRedacted,
  type WorkflowEditorDiffChange,
  type WorkflowEditorDiffEntity,
  type WorkflowEditorDiffEntry,
  type WorkflowEditorDiffField,
  type WorkflowEditorDiffOptions,
  type WorkflowEditorDiffSummary,
  type WorkflowEditorDocumentDiff,
} from "./core-diff";
export {
  changeWorkflowEditorWireTies,
  createWorkflowEditorWireTieOperation,
  followWorkflowEditorWireTiesToNodes,
  withWorkflowEditorWireTies,
  type WorkflowEditorWireTie,
  type WorkflowEditorWireTieChange,
} from "./core-wire-ties";
export {
  changeWorkflowEditorAnnotations,
  createWorkflowEditorAnnotationOperation,
  followWorkflowEditorAttachmentsToNodes,
  withWorkflowEditorAnnotations,
  withWorkflowEditorPresentation,
  type WorkflowEditorAnnotation,
  type WorkflowEditorAnnotationChange,
  type WorkflowEditorAnnotationTarget,
  type WorkflowEditorPresentationDocument,
} from "./core-annotations";
export {
  getWorkflowEditorSharedInspectorFields,
  isWorkflowEditorInspectorFieldPath,
  isWorkflowEditorInspectorFieldVisible,
  isWorkflowEditorSecretReference,
  readWorkflowEditorFieldPath,
  readWorkflowEditorFieldValue,
  validateWorkflowEditorFieldValue,
  validateWorkflowEditorInspectorFieldDefinitions,
  workflowEditorInspectorFieldKinds,
  workflowEditorMixedFieldValue,
  writeWorkflowEditorFieldPath,
  type WorkflowEditorInspectorFieldDefinition,
  type WorkflowEditorInspectorFieldDiagnostic,
  type WorkflowEditorInspectorFieldKind,
  type WorkflowEditorInspectorFieldOption,
  type WorkflowEditorKeyValueRow,
  type WorkflowEditorSecretReference,
  type WorkflowEditorSharedInspectorField,
} from "./core-inspector-fields";
export {
  formatWorkflowExecutionDuration,
  getWorkflowExecutionEdgeStatus,
  getWorkflowExecutionNodeDuration,
  getWorkflowExecutionNodePresentation,
  type WorkflowExecutionEdgeSnapshot,
  type WorkflowExecutionEdgeState,
  type WorkflowExecutionNodeSnapshot,
  type WorkflowExecutionNodeState,
  type WorkflowExecutionArtifact,
  type WorkflowExecutionArtifactProvenance,
  type WorkflowExecutionEvidence,
  type WorkflowExecutionPortValue,
  type WorkflowExecutionPortValues,
  type WorkflowExecutionPresentation,
  type WorkflowExecutionSnapshot,
} from "./core-execution";
export {
  boundWorkflowExecutionPortValue,
  createWorkflowExecutionPortValues,
  createWorkflowExecutionRevisionCheck,
  getWorkflowEditorEdgeRunValue,
  workflowExecutionMaxPortValueLength,
  workflowExecutionPortValuePreviewLength,
  type WorkflowEditorEdgeRunValue,
  type WorkflowEditorEdgeRunValueAvailability,
  type WorkflowEditorRunEndpoint,
  type WorkflowExecutionPortValueOptions,
} from "./core-execution-values";
export {
  applyWorkflowRunnerEventToSnapshot,
  createWorkflowExecutionSnapshotFromLiveRun,
  type WorkflowEngineLiveRunStatus,
  createWorkflowExecutionSnapshotFromRunnerEvents,
  type WorkflowRunnerLifecycleEvent,
} from "./core-execution-events";
export {
  copyWorkflowEditorSelection,
  duplicateWorkflowEditorSelection,
  normalizeWorkflowEditorSelection,
  pasteWorkflowEditorClipboardPayload,
  removeWorkflowEditorSelection,
  workflowEditorClipboardFormat,
  workflowEditorClipboardVersion,
  type WorkflowEditorClipboardPayload,
  type WorkflowEditorPasteOptions,
  type WorkflowEditorPasteResult,
} from "./core-clipboard";
export {
  addWorkflowEditorArrayConstructorInputToNode,
  formatWorkflowEditorArrayConstructorExpression,
  getWorkflowEditorArrayConstructorInputs,
  isWorkflowEditorArrayConstructorNode,
  removeWorkflowEditorArrayConstructorInputFromNode,
} from "./core-array-constructor";
export {
  composeWorkflowEditorNodes,
  createWorkflowEditorComposedNode,
  hasWorkflowEditorNodeComposition,
  restoreWorkflowEditorComposedNode,
  type WorkflowEditorComposeNodesOptions,
} from "./core-composition";
export { connectWorkflowEditorNodes, validateWorkflowEditorConnection } from "./core-connections";
export {
  detectWorkflowEditorCycles,
  isWorkflowEditorDirectedAcyclicGraph,
  topologicallySortWorkflowEditorNodes,
  wouldCreateWorkflowEditorCycle,
} from "./core-dag";
export {
  addWorkflowEditorArrayConstructorInput,
  addWorkflowEditorObjectConstructorInput,
  addWorkflowEditorObjectDecompositionOutput,
  removeWorkflowEditorArrayConstructorInput,
  removeWorkflowEditorObjectConstructorInput,
  removeWorkflowEditorObjectDecompositionOutput,
  updateWorkflowEditorObjectConstructorExpression,
  updateWorkflowEditorObjectConstructorSchema,
} from "./core-dynamic-port-mutations";
export {
  applyWorkflowGraphOperation,
  createWorkflowGraphRuntime,
  type WorkflowGraphOperation,
  type WorkflowGraphRuntimeState,
} from "./core-graph-runtime";
export { getWorkflowEditorJsonPrimitiveSourceName } from "./core-json-primitive";
export {
  addWorkflowEditorEdge,
  addWorkflowEditorNode,
  createWorkflowEditorGroup,
  duplicateWorkflowEditorNode,
  findWorkflowEditorEdge,
  findWorkflowEditorGroup,
  findWorkflowEditorNode,
  getWorkflowEditorGroupBounds,
  getWorkflowEditorNodeGroupId,
  moveWorkflowEditorGroup,
  moveWorkflowEditorNode,
  removeWorkflowEditorEdge,
  removeWorkflowEditorNode,
  ungroupWorkflowEditorGroup,
  updateWorkflowEditorGroup,
  updateWorkflowEditorNode,
  updateWorkflowEditorNodeWorkflowReference,
  type WorkflowEditorCreateGroupOptions,
  type WorkflowEditorDuplicateNodeOptions,
} from "./core-mutations";
export { resolveWorkflowEditorDocumentTypes } from "./core-node-behaviors";
export {
  normalizeWorkflowEditorDocument,
  repairWorkflowEditorDocument,
} from "./core-normalization";
export {
  addWorkflowEditorObjectConstructorInputToNode,
  formatWorkflowEditorObjectConstructorExpression,
  getWorkflowEditorObjectConstructorInputs,
  getWorkflowEditorObjectConstructorSchema,
  isWorkflowEditorObjectConstructorNode,
  isWorkflowEditorObjectConstructorSchema,
  removeWorkflowEditorObjectConstructorInputFromNode,
  updateWorkflowEditorObjectConstructorExpressionInNode,
  updateWorkflowEditorObjectConstructorPropertiesInNode,
  updateWorkflowEditorObjectConstructorSchemaInNode,
} from "./core-object-constructor";
export {
  addWorkflowEditorObjectDecompositionOutputToNode,
  formatWorkflowEditorObjectDecompositionExpression,
  getWorkflowEditorObjectDecompositionOutputs,
  isWorkflowEditorObjectDecompositionNode,
  removeWorkflowEditorObjectDecompositionOutputFromNode,
  updateWorkflowEditorObjectDecompositionPropertiesInNode,
} from "./core-object-decomposition";
export {
  parseWorkflowEditorObjectConstructorExpression,
  validateWorkflowEditorObjectConstructorExpression,
} from "./core-object-expression";
export {
  analyzeWorkflowEditorPortTypes,
  isWorkflowEditorPortTypeAssignable,
} from "./core-type-system";
export {
  WorkflowEditorDocumentValidationError,
  assertWorkflowEditorDocument,
  validateWorkflowEditorDocument,
  workflowEditorValidationPolicies,
} from "./core-validation";
export {
  getWorkflowEditorReferencedDocumentIds,
  hasWorkflowEditorWorkflowReference,
  isWorkflowEditorReferenceDepth,
  normalizeWorkflowEditorWorkflowReference,
} from "./core-workflow-references";
