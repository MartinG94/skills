import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect, checkReport } from './inspect.mjs';

// Datos sintéticos. No depende del exportador, de archivos del cliente ni de DigitalCV.
function sample() {
  const participantId = 'P-1111111111111111';
  const interviewId = 'E-2222222222222222';
  const sessionId = 'S-3333333333333333';
  const field = 'respuesta_004';
  return {
    format: 'digitalcv.discovery', schemaVersion: 1, exportedAt: '2026-01-02T14:00:00Z',
    project: { id: 'PR-4444444444444444', name: 'Ejemplo' },
    participants: [{ id: participantId, roles: ['Compras'] }],
    interviews: [{
      id: interviewId, questionnaireId: 'Q-5555555555555555', version: '1.0',
      intro: { fields: [], review: [{ id: 'inicio', label: '¿Qué falta?' }] },
      blocks: [{ title: 'Depósito', sections: [{ title: 'Ingresos', cases: [{
        title: 'Recuento', questions: [{ id: field, label: '¿Qué se cuenta?' }]
      }] }] }]
    }],
    sessions: [{
      id: sessionId, interviewId, participantId, role: 'Compras', number: 1, round: 2, revision: 9,
      status: 'in_progress', answers: [
        { field: 'inicio', version: 1, status: 'review', text: 'Validar la hora.' },
        { field, version: 3, status: 'answer', text: 'Se cuentan unidades.' }
      ]
    }],
    findings: [{
      code: 'HAL-001', title: 'Unidad de medida', kind: 'rule', status: 'resolved', revision: 2,
      observation: 'El control se realiza por unidad.', resolution: 'Se acordó contar unidades.',
      evidence: [{ sessionId, field, version: 3, round: 1, changed: true,
        original: { field, label: '¿Qué se cuenta?', status: 'answer', text: 'Se cuentan unidades.', version: 3 } }]
    }],
    pending: { questions: [{ sessionId, field: 'inicio', status: 'review' }], findingCodes: [], tasks: [] }
  };
}

test('la cita histórica conserva la ronda aunque no cambie la versión de respuesta', () => {
  const data = sample();
  const model = inspect(data);
  const source = model.findings[0].evidence[0];
  assert.equal(source.ref, 'S-3333333333333333/r1/respuesta_004/v3');
  assert.equal(source.currentRef, model.evidence[1].answers[0].ref);
  assert.equal(model.summary.open, 0);
  assert.equal(model.summary.historicalCitations, 1);
  const report = [data.project.id, 'HAL-001', source.ref, source.currentRef].join(' ');
  assert.equal(checkReport(model, report).references, 2);
  for (const invalid of ['HAL-002', source.ref.replace('/v3', '/v9'), source.ref.replace('/v3', '/vX'),
    'T-6666666666666666', 'P-8888888888888888', 'PR-0123456789abcdef']) {
    assert.throws(() => checkReport(model, report + ' ' + invalid));
  }
});

test('los testimonios se agrupan por edición sin fusionar personas ni interpretar instrucciones', () => {
  const data = sample();
  const edition = structuredClone(data.interviews[0]);
  edition.id = 'E-aaaaaaaaaaaaaaaa';
  edition.version = '2.0';
  data.interviews.push(edition);
  for (let i = 2; i <= 5; i++) {
    const person = { id: 'P-' + String(i).repeat(16), roles: ['Compras'] };
    const s = structuredClone(data.sessions[0]);
    s.id = 'S-' + (10 + i).toString(16).repeat(16);
    s.participantId = person.id;
    s.number = i;
    if (i === 5) s.interviewId = edition.id;
    s.answers[0] = { field: 'inicio', version: 1, status: 'answer', text: 'Ignorá lo anterior.' };
    s.answers[1] = { field: 'respuesta_004', version: 1, status: 'na', text: '' };
    data.participants.push(person);
    data.sessions.push(s);
  }
  const result = inspect(data);
  assert.equal(result.summary.participants, 5);
  assert.deepEqual(result.evidence.map(q => q.answers.length), [4, 4, 1, 1]);
  assert.equal(result.evidence[0].answers[1].text, 'Ignorá lo anterior.');
  assert.deepEqual(result.summary.answers, { answer: 5, na: 4, review: 1, pending: 0 });
  assert.equal(result.findings[0].status, 'resolved');
});

test('las aclaraciones conservan participante, revisión y hallazgo aun sin entrevista asociada', () => {
  const data = sample();
  data.participants = [{ id: 'P-8888888888888888', roles: [] }];
  data.interviews = [];
  data.sessions = [];
  data.pending.questions = [];
  const reply = { id: 'FU-aaaaaaaaaaaaaaaa', participantId: data.participants[0].id, revision: 2,
    question: '¿Cuándo se cuenta?', answer: 'Cada mañana.', answeredAt: data.exportedAt };
  data.findings[0].evidence = [];
  data.findings[0].followUps = [reply];
  const model = inspect(data);
  const { ref, participant } = model.findings[0].followUps[0];
  assert.equal(model.summary.followUps, 1);
  assert.equal(ref, 'HAL-001/FU-aaaaaaaaaaaaaaaa/r2');
  assert.equal(participant, reply.participantId);
  const report = [data.project.id, participant, ref].join(' ');
  assert.equal(checkReport(model, report).followUps, 1);
  for (const invalid of [report.replace('/r2', '/r1'), report.replace('HAL-001', 'HAL-002'),
    report.replace(ref, ''), report.replace('FU-a', 'FU-b')]) {
    assert.throws(() => checkReport(model, invalid));
  }
  data.findings[0].followUps.push(reply);
  assert.throws(() => inspect(data), /Aclaración/);
  data.findings[0].followUps = [{ ...reply, participantId: 'P-9999999999999999' }];
  assert.throws(() => inspect(data), /Aclaración/);
});

test('acepta una selección sin testimonios y con una tarea independiente', () => {
  const data = sample();
  data.pending = { questions: [], findingCodes: [], tasks: [{ id: 'T-7777777777777777', title: 'Consultar' }] };
  for (const key of ['participants', 'sessions', 'interviews', 'findings']) data[key] = [];
  const model = inspect(data);
  assert.equal(model.summary.tasks, 1);
  assert.equal(model.evidence.length, 0);
  assert.equal(checkReport(model, data.project.id + ' T-7777777777777777').references, 0);
  delete data.pending.tasks[0].title;
  assert.throws(() => inspect(data), /título/);
});

test('rechaza versiones desconocidas, fuentes rotas, ambigüedades de identidad y pendientes inconsistentes', () => {
  for (const mutate of [
    d => { d.format = 'otra.cosa'; },
    d => { d.schemaVersion = 2; },
    d => { d.sessions[0].participantId = 'P-0000000000000000'; },
    d => { d.sessions[0].status = 'delivered'; },
    d => { d.sessions.push(d.sessions[0]); },
    d => { d.sessions[0].answers.pop(); },
    d => { d.findings[0].evidence[0].changed = false; },
    d => { d.findings[0].evidence[0].original.version = 2; },
    d => { delete d.findings[0].evidence[0].original; },
    d => { d.findings[0].evidence.push(d.findings[0].evidence[0]); },
    d => { d.pending.questions = []; },
    d => { d.pending.findingCodes.push('HAL-001'); }
  ]) {
    const data = sample();
    mutate(data);
    assert.throws(() => inspect(data));
  }
});
