#!/usr/bin/env node
// Lector local de DigitalCV. Comprueba procedencia y estados, nunca interpreta respuestas.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function requireThat(value, message) {
  if (!value) throw new Error(message);
}

function rows(value, location) {
  requireThat(Array.isArray(value), 'Se esperaba una lista en ' + location);
  return value;
}

const string = value => typeof value === 'string';
const positive = value => Number.isSafeInteger(value) && value > 0;
const alias = (value, prefix) => string(value) && new RegExp('^' + prefix + '-[a-f0-9]{16}$').test(value);
const fieldId = value => string(value) && /^[a-z][a-z0-9_-]{0,79}$/i.test(value);
const ref = (sid, round, answer) => `${sid}/r${round}/${answer.field}/v${answer.version}`;
const pendingKey = (sid, answer) => [sid, answer.field, answer.status].join('/');

function index(items, name, key, valid) {
  const map = new Map();
  rows(items, name).forEach((item, i) => {
    const id = item?.[key];
    requireThat(valid(id) && !map.has(id), `${name}[${i}] tiene ${key} inválido o duplicado`);
    map.set(id, item);
  });
  return map;
}

function checkPending(actual, expected, name) {
  requireThat(actual.length === expected.size && new Set(actual).size === actual.length &&
    actual.every(key => expected.has(key)), 'Índice inconsistente en pending.' + name);
}

function questions(edition) {
  const fields = new Map();
  const add = (question, path) => {
    requireThat(fieldId(question?.id) && !fields.has(question.id) && string(question.label),
      'Pregunta inválida o repetida en ' + edition.id);
    fields.set(question.id, { ...path, field: question.id, label: question.label,
      help: question.help, diagram: question.diagram, answers: [] });
  };
  const intro = edition.intro;
  for (const group of ['fields', 'review']) {
    for (const q of rows(intro?.[group], 'intro.' + group)) add(q, { section: 'intro.' + group });
  }
  for (const block of rows(edition.blocks, 'blocks')) {
    for (const section of rows(block?.sections, 'sections')) {
      for (const item of rows(section?.cases, 'cases')) {
        for (const q of rows(item?.questions, 'questions')) {
          add(q, { block: block.title, section: section.title, group: item.title, prompt: item.prompt,
            sectionDiagram: section.diagram?.alt, groupDiagram: item.diagram?.alt });
        }
      }
    }
  }
  return fields;
}

function validAnswer(value) {
  return value && string(value.text) && ['answer', 'pending', 'review', 'na'].includes(value.status) &&
    (positive(value.version) || (value.version === 0 && value.status === 'pending')) &&
    (value.status !== 'answer' || value.text.trim()) && (value.choice === undefined || string(value.choice));
}

const office = 'application/vnd.openxmlformats-officedocument.';
const extensions = new Map([
  ['application/pdf', ['pdf']], ['image/jpeg', ['jpg', 'jpeg']], ['image/png', ['png']],
  ['image/webp', ['webp']], [office + 'wordprocessingml.document', ['docx']],
  [office + 'spreadsheetml.sheet', ['xlsx']]
]);

function fileMetadata(id, file) {
  const suffixes = extensions.get(file?.type);
  requireThat(suffixes && positive(file.size) && string(file.sha256) && /^[a-f0-9]{64}$/.test(file.sha256),
    'Metadatos de archivo inválidos en ' + id);
  // path describe una entrada del ZIP. Nunca usarlo para abrir un archivo local.
  requireThat(file.path === undefined || suffixes.some(ext => file.path === `documentos/${id}.${ext}`),
    'Ruta de archivo inválida en ' + id);
  return { type: file.type, size: file.size, sha256: file.sha256, path: file.path };
}

function readDocuments(items, sessions, current, notes) {
  const documents = index(items, 'documents', 'id', id => alias(id, 'DOC'));
  const selectedEditions = new Set([...sessions.values()].map(session => session.interviewId));
  return [...documents.values()].map(doc => {
    const { id, kind, revision, title, category, description, source, date,
      interviewId, sessionId, round, field, findingCode } = doc;
    requireThat(['project', 'attachment'].includes(kind) && positive(revision) &&
      [title, category, description, source, date].every(string) && title.trim() &&
      (!date || (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
        new Date(date).toISOString().slice(0, 10) === date)), 'Datos de documento inválidos en ' + id);
    const session = sessions.get(sessionId);
    const answer = current.get(sessionId)?.get(field);
    requireThat((interviewId === undefined || selectedEditions.has(interviewId)) &&
      (sessionId === undefined ? round === undefined : session && session.interviewId === interviewId && session.round === round) &&
      (field === undefined || answer) && (findingCode === undefined || notes.has(findingCode)) &&
      (kind !== 'attachment' || (answer && doc.file)), 'Procedencia de documento inconsistente en ' + id);
    return { ref: `${id}/r${revision}`, id, kind, revision, title, category, description, source, date,
      interviewId, sessionId, round, field, findingCode,
      ...(answer && { answerRef: ref(sessionId, round, answer), sessionStatus: session.status }),
      ...(doc.file !== undefined && { file: fileMetadata(id, doc.file) }) };
  });
}

export function inspect(data) {
  requireThat(data?.format === 'digitalcv.discovery' && data.schemaVersion === 1,
    'Se requiere la exportación consolidada digitalcv.discovery v1 del resumen del proyecto.');
  const project = data.project;
  requireThat(alias(project?.id, 'PR') && string(project.name) && string(data.exportedAt) &&
    Number.isFinite(Date.parse(data.exportedAt)), 'Proyecto o fecha de exportación inválidos.');
  const people = index(data.participants, 'participants', 'id', id => alias(id, 'P'));
  const editions = index(data.interviews, 'interviews', 'id', id => alias(id, 'E'));
  const sessions = index(data.sessions, 'sessions', 'id', id => alias(id, 'S'));
  const notes = index(data.findings, 'findings', 'code', code => string(code) && /^HAL-\d{3,}$/.test(code));
  const tasks = index(data.pending?.tasks, 'pending.tasks', 'id', id => alias(id, 'T'));
  for (const task of tasks.values()) {
    requireThat(string(task.title) && task.title.trim(), 'Falta el título de una tarea en pending.tasks.');
  }
  const byEdition = new Map();
  const evidence = [];
  const interviews = [];
  for (const e of editions.values()) {
    requireThat(alias(e.questionnaireId, 'Q') && string(e.version), 'Datos de edición inválidos.');
    const fields = questions(e);
    byEdition.set(e.id, fields);
    for (const q of fields.values()) evidence.push({ edition: e.id, ...q });
    interviews.push({ id: e.id, questionnaireId: e.questionnaireId, version: e.version, title: e.title,
      topic: e.topic, introduction: e.intro.description, topics: e.intro.topics, fields: fields.size });
  }

  const citations = new Set();
  const pendingQuestions = new Set();
  const counts = { answer: 0, na: 0, review: 0, pending: 0 };
  const roster = [];
  const current = new Map();
  for (const s of sessions.values()) {
    const fields = byEdition.get(s.interviewId);
    const person = people.get(s.participantId);
    requireThat(fields && Array.isArray(person?.roles) && string(s.role) && person.roles.includes(s.role) &&
      positive(s.round) && positive(s.revision) && ['in_progress', 'delivered'].includes(s.status),
    'Edición, persona, rol, ronda o estado inválido en ' + s.id);
    roster.push({ session: s.id, participant: s.participantId, role: s.role, edition: s.interviewId,
      number: s.number, round: s.round, revision: s.revision, status: s.status });
    const answers = index(s.answers, 'answers', 'field', field => fields.has(field));
    requireThat(answers.size === fields.size, 'Preguntas sin registro de estado en ' + s.id);
    current.set(s.id, answers);
    for (const a of answers.values()) {
      requireThat(validAnswer(a), 'Estado o versión de respuesta inválidos en ' + s.id);
      const key = ref(s.id, s.round, a);
      citations.add(key);
      counts[a.status]++;
      if (a.status === 'pending' || a.status === 'review') {
        requireThat(s.status !== 'delivered', 'Pendiente en sesión entregada ' + s.id);
        pendingQuestions.add(pendingKey(s.id, a));
      }
      fields.get(a.field).answers.push({ ref: key, participant: s.participantId, role: s.role, sessionStatus: s.status,
        status: a.status, text: a.text, choice: a.choice });
    }
  }

  const open = new Set();
  const findings = [];
  const history = new Map();
  const followUpIds = new Set();
  for (const f of notes.values()) {
    requireThat(positive(f.revision) && ['open', 'validation', 'resolved'].includes(f.status) &&
      ['discrepancy', 'ambiguity', 'missing', 'improvement', 'rule', 'risk', 'need'].includes(f.kind) &&
      string(f.title) && string(f.observation) && (f.status !== 'resolved' || (string(f.resolution) && f.resolution.trim())),
    'Ficha inválida en ' + f.code);
    if (f.status !== 'resolved') open.add(f.code);
    const seen = new Set();
    const sources = rows(f.evidence, 'evidence').map(source => {
      const s = sessions.get(source?.sessionId);
      const now = current.get(s?.id)?.get(source?.field);
      const error = 'Cita sin respaldo, repetida o inconsistente en ' + f.code;
      requireThat(now && positive(source.round) && source.round <= s.round &&
        positive(source.version) && source.version <= now.version, error);
      const id = ref(s.id, source.round, source);
      const latest = ref(s.id, s.round, now);
      requireThat(!seen.has(id) && source.changed === (id !== latest), error);
      seen.add(id);
      if (id === latest) {
        requireThat(source.original === undefined, error);
        return { ref: id };
      }
      const prior = source.original;
      requireThat(validAnswer(prior) && string(prior.label) && prior.version === source.version &&
        prior.field === source.field, error);
      const original = { label: prior.label, status: prior.status, text: prior.text, choice: prior.choice };
      const copy = JSON.stringify(original);
      requireThat(!history.has(id) || history.get(id) === copy, error);
      history.set(id, copy);
      citations.add(id);
      return { ref: id, original, currentRef: latest };
    });
    const followUps = rows(f.followUps === undefined ? [] : f.followUps, 'followUps').map(reply => {
      requireThat(alias(reply?.id, 'FU') && !followUpIds.has(reply.id) &&
        people.has(reply.participantId) && positive(reply.revision) &&
        string(reply.question) && reply.question.trim() && string(reply.answer) && reply.answer.trim() &&
        string(reply.answeredAt) && Number.isFinite(Date.parse(reply.answeredAt)),
      'Aclaración inválida o repetida en ' + f.code);
      followUpIds.add(reply.id);
      return { ref: `${f.code}/${reply.id}/r${reply.revision}`, participant: reply.participantId,
        question: reply.question, answer: reply.answer, answeredAt: reply.answeredAt };
    });
    findings.push({ code: f.code, revision: f.revision, kind: f.kind, priority: f.priority,
      status: f.status, process: f.process, title: f.title, observation: f.observation, question: f.question,
      resolution: f.resolution, evidence: sources, followUps });
  }
  checkPending(rows(data.pending.questions, 'pending.questions').map(q => pendingKey(q?.sessionId, q || {})),
    pendingQuestions, 'questions');
  checkPending(rows(data.pending.findingCodes, 'pending.findingCodes'), open, 'findingCodes');
  const documents = readDocuments(data.documents === undefined ? [] : data.documents, sessions, current, notes);
  requireThat(sessions.size || notes.size || tasks.size || documents.length, 'La selección está vacía.');
  const delivered = roster.filter(s => s.status === 'delivered').length;
  const summary = { project: project.id, exportedAt: data.exportedAt, participants: people.size,
    editions: editions.size, sessions: sessions.size, delivered, inProgress: sessions.size - delivered,
    fields: evidence.length, answers: counts, findings: findings.length, open: open.size,
    historicalCitations: history.size, followUps: followUpIds.size, tasks: tasks.size,
    documents: documents.length, withFileMetadata: documents.filter(doc => doc.file).length,
    withArchivePath: documents.filter(doc => doc.file?.path).length };
  return { summary, context: { project, interviews, roster }, evidence, findings, documents, pending: data.pending, citations };
}

export function checkReport(model, report) {
  const refs = new Set(report.match(/\bS-[\w-]+\/[\w/-]*/gi) || []);
  const codes = new Set(report.match(/\bHAL-\d+\b/g) || []);
  const projects = new Set(report.match(/\bPR-[\da-f]{16}\b/gi) || []);
  requireThat(projects.size === 1 && projects.has(model.summary.project), 'Falta el proyecto correcto o se mezclaron proyectos.');
  requireThat(!model.summary.sessions || refs.size, 'Faltan citas de respuestas.');
  for (const key of refs) requireThat(model.citations.has(key), 'Cita de respuesta inexistente en el archivo.');
  const known = new Set(model.findings.map(f => f.code));
  for (const code of codes) requireThat(known.has(code), 'Código HAL inexistente en el archivo.');
  const replies = model.findings.flatMap(f => f.followUps);
  const allowed = new Set(replies.map(row => row.ref));
  const cited = new Set(report.match(/\b(?:HAL-\d+\/)?FU-[\w-]+(?:\/[\w/-]*)?/gi) || []);
  for (const key of cited) requireThat(allowed.has(key), 'Cita de aclaración inválida o ajena al hallazgo.');
  requireThat(!allowed.size || cited.size, 'Faltan citas de aclaraciones.');
  const documentRefs = new Set(model.documents.map(doc => doc.ref));
  const citedDocs = new Set(report.match(/\bDOC-[\w-]+(?:\/[\w/-]*)?/gi) || []);
  for (const key of citedDocs) requireThat(documentRefs.has(key), 'Cita de documento desconocida o sin su revisión exacta.');
  requireThat(!documentRefs.size || citedDocs.size, 'Faltan citas de documentos.');
  const identifiers = new Set([
    ...replies.map(row => row.participant),
    ...model.context.roster.flatMap(s => [s.session, s.participant]),
    ...model.context.interviews.flatMap(e => [e.id, e.questionnaireId]),
    ...model.pending.tasks.map(t => t.id)
  ]);
  for (const id of report.match(/\b[SPTEQ]-[\da-f]{16}\b/gi) || []) {
    requireThat(identifiers.has(id), 'Alias desconocido en el informe.');
  }
  return { project: model.summary.project, references: refs.size, findings: codes.size,
    followUps: cited.size, documents: citedDocs.size };
}

function selectedDocument(model, key) {
  const doc = model.documents.find(item => item.id === key || item.ref === key);
  requireThat(doc, 'El documento o la revisión no está en la selección.');
  return doc;
}

function verifyFile(doc, path) {
  requireThat(doc.file, 'El documento solo tiene una referencia, sin metadatos de archivo.');
  const stat = statSync(path);
  requireThat(stat.isFile() && stat.size === doc.file.size, 'El tamaño del archivo no coincide con el registro.');
  const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
  requireThat(digest === doc.file.sha256, 'El contenido del archivo no coincide con el registro.');
  return { ref: doc.ref, verified: true };
}

function main([file, view = 'summary', ...args]) {
  requireThat(file, 'Uso: node inspect.mjs archivo.json [summary|context|evidence|findings|documents|pending|verify-file DOC-id original|check informe.md]');
  const model = inspect(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')));
  if (view === 'check' && args.length === 1) return checkReport(model, readFileSync(args[0], 'utf8'));
  if (['summary', 'context', 'pending'].includes(view) && !args.length) return model[view];
  if (view === 'verify-file' && args.length === 2) return verifyFile(selectedDocument(model, args[0]), args[1]);
  requireThat(['evidence', 'findings', 'documents'].includes(view) && args.length <= 1, 'Vista o argumentos inválidos.');
  if (view === 'documents' && args[0]?.startsWith('DOC-')) return [selectedDocument(model, args[0])];
  const start = Number(args[0] ?? 0);
  if (view === 'evidence' && fieldId(args[0])) {
    const matches = model.evidence.filter(e => e.field === args[0]);
    requireThat(matches.length, 'El campo no está en la selección.');
    return matches;
  }
  requireThat(Number.isSafeInteger(start) && start >= 0, 'Se esperaba un desplazamiento desde 0 o un campo.');
  const items = model[view];
  return { total: items.length, start, next: start + 10 < items.length ? start + 10 : null, items: items.slice(start, start + 10) };
}

if (process.argv[1] && existsSync(process.argv[1]) &&
    realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.stdout.write(JSON.stringify(main(process.argv.slice(2)), null, 2) + '\n');
  } catch (error) {
    const message = error instanceof SyntaxError ? 'JSON inválido.' :
      error.code ? 'No se pudo leer el archivo local.' : error.message;
    console.error(message);
    process.exitCode = 1;
  }
}
