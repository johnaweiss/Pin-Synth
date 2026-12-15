// Generates the same portable workload as the browser stress test.
// Usage: node tests/create-large-project.mjs /path/to/Large-test.project.msgpack
import {writeFile} from 'node:fs/promises';
import {fixture} from './project-fixture.mjs';
import {encodeArchive,decodeArchive} from '../src/js/archive-codec.mjs';
import {projectExport,decodeProjects,identifyProject} from '../src/js/projects.mjs';
const filename=process.argv[2]??'Large-test.project.msgpack';
const project=fixture('Large Project',2000,60,1000,12000);
const binary=encodeArchive(projectExport([identifyProject(project)]));
const [verified]=decodeProjects(decodeArchive(binary));
if(verified.patches.length!==2000||verified.sequences.length!==60||verified.sequences.some(s=>s.sequence.steps.length!==1000)||verified.workspace.history.length!==12000||verified.workspace.sequenceHistory.length!==12000)throw Error('Fixture verification failed');
await writeFile(filename,binary);
console.log('Created verified fixture:',filename,binary.byteLength,'bytes');
