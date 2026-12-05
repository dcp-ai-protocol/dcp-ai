/**
 * DCP-04 handshake revision 2 (`dcp-a2a/r2`) vectors: writes tests/interop/v2/a2a_r2_vectors.json from the
 * TypeScript SDK (src/a2a/r2), the reference implementation. Sections and how to replay them are in the
 * file's `_description`.
 *
 * Deterministic: every key is derived from a public name, ML-DSA-65 signs without randomness, the X-Wing
 * seeds, nonces and encapsulation randomness are derived from labels, and the clock is fixed, so a second run
 * writes the same bytes. Before writing, the X-Wing values are recomputed from their parts (SHAKE256 seed
 * expansion, ML-KEM-768 and node:crypto X25519, the SHA3-256 combiner) and every negative case is checked to
 * fail as stated.
 *
 * Run (from sdks/typescript):
 *   A2A_R2_WRITE_VECTORS=1 npx --no -- vitest run src/__tests__/a2a-r2-vectors.test.ts    write the file
 *   npx --no -- vitest run src/__tests__/a2a-r2-vectors.test.ts                           check it matches
 * or `<vite-node> src/__tests__/generate-a2a-r2-vectors.ts [--check]`.
 */
import { createHash, createPrivateKey, createPublicKey, diffieHellman } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';

import {
  R2_DEFAULTS,
  R2_HKDF_LABELS,
  R2_PROTOCOL,
  R2_SIGNATURE_SUITE,
  R2_SUITE,
  R2KemError,
  aeadOpen,
  aeadSeal,
  applicationSecrets,
  b64,
  canonicalBytes,
  finishedKey,
  finishedMac,
  handshakeSecrets,
  hex,
  hkdfExpandLabel,
  hkdfExtract,
  hkdfLabelInfo,
  nextExtract,
  recordAad,
  recordNonce,
  rekeySecrets,
  rekeyTranscriptHash,
  sessionIdBytes,
  trafficKeys,
  transcriptHash,
  xwingCombiner,
  xwingDecapsulate,
  xwingEncapsulate,
  xwingPublicKey,
  type R2Direction,
} from '../a2a/r2/primitives.js';
import {
  createR2Initiator,
  createR2Responder,
  setR2TestHooks,
  type R2LocalIdentity,
  type R2PeerPolicy,
  type R2TestHooks,
} from '../a2a/r2/handshake.js';
import { r2NewSession, type R2Session } from '../a2a/r2/session.js';
import type { AlgorithmRegistry } from '../core/crypto-registry.js';
import type { RevocationSubjects } from '../core/admission.js';
import {
  AGENT_KEYS_EXPIRE_ISO,
  EXPIRES_ISO,
  INITIATOR,
  ISSUED_ISO,
  KEYS_CREATED_ISO,
  NOW,
  NOW_ISO,
  RESPONDER,
  SNAPSHOT_ISO,
  buildBundle,
  buildCast,
  labelledBytes,
  localIdentity,
  replayRandom,
  seededPair,
  snapshotSource,
  trustSet,
  trustedPrincipal,
  type Cast,
  type SeededKey,
} from './a2a-r2-fixtures.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const A2A_R2_VECTORS_PATH = resolve(
  __dirname,
  '../../../../tests/interop/v2/a2a_r2_vectors.json',
);

// ── X-Wing test vectors of draft-connolly-cfrg-xwing-kem-11, Appendix C (copied verbatim, hex) ──

const XWING_DRAFT_VECTORS = [
  {
    seed: '7f9c2ba4e88f827d616045507605853ed73b8093f6efbc88eb1a6eacfa66ef26',
    eseed:
      '3cb1eea988004b93103cfb0aeefd2a686e01fa4a58e8a3639ca8a1e3f9ae57e235b8cc873c23dc62b8d260169afa2f75' +
      'ab916a58d974918835d25e6a435085b2',
    pk:
      'e2236b35a8c24b39b10aa1323a96a919a2ced88400633a7b07131713fc14b2b5b19cfc3da5fa1a92c49f25513e0fd30d' +
      '6b1611c9ab9635d7086727a4b7d21d34244e66969cf15b3b2a785329f61b096b277ea037383479a6b556de7231fe4b7f' +
      'a9c9ac24c0699a0018a5253401bacfa905ca816573e56a2d2e067e9b7287533ba13a937dedb31fa44baced4076992361' +
      '0034ae31e619a170245199b3c5c39864859fe1b4c9717a07c30495bdfb98a0a002ccf56c1286cef5041dede3c44cf16b' +
      'f562c7448518026b3d8b9940680abd38a1575fd27b58da063bfac32c39c30869374c05c1aeb1898b6b303cc68be45534' +
      '6ee0af699636224a148ca2aea10463111c709f69b69c70ce8538746698c4c60a9aef0030c7924ceec42a5d36816f545e' +
      'ae13293460b3acb37ea0e13d70e4aa78686da398a8397c08eaf96882113fe4f7bad4da40b0501e1c753efe73053c8701' +
      '4e8661c33099afe8bede414a5b1aa27d8392b3e131e9a70c1055878240cad0f40d5fe3cdf85236ead97e2a97448363b2' +
      '808caafd516cd25052c5c362543c2517e4acd0e60ec07163009b6425fc32277acee71c24bab53ed9f29e74c66a0a3564' +
      '955998d76b96a9a8b50d1635a4d7a67eb42df5644d330457293a8042f53cc7a69288f17ed55827e82b28e82665a86a14' +
      'fbd96645eca8172c044f83bc0d8c0b4c8626985631ca87af829068f1358963cb333664ca482763ba3b3bb208577f9ba6' +
      'ac62c25f76592743b64be519317714cb4102cb7b2f9a25b2b4f0615de31decd9ca55026d6da0b65111b16fe52feed8a4' +
      '87e144462a6dba93728f500b6ffc49e515569ef25fed17aff520507368253525860f58be3be61c964604a6ac814e6935' +
      '596402a520a4670b3d284318866593d15a4bb01c35e3e587ee0c67d2880d6f2407fb7a70712b838deb96c5d7bf2b44bc' +
      'f6038ccbe33fbcf51a54a584fe90083c91c7a6d43d4fb15f48c60c2fd66e0a8aad4ad64e5c42bb8877c0ebec2b5e387c' +
      '8a988fdc23beb9e16c8757781e0a1499c61e138c21f216c29d076979871caa6942bafc090544bee99b54b16cb9a9a364' +
      'd6246d9f42cce53c66b59c45c8f9ae9299a75d15180c3c952151a91b7a10772429dc4cbae6fcc622fa8018c63439f890' +
      '630b9928db6bb7f9438ae4065ed34d73d486f3f52f90f0807dc88dfdd8c728e954f1ac35c06c000ce41a0582580e3bb5' +
      '7b672972890ac5e7988e7850657116f1b57d0809aaedec0bede1ae148148311c6f7e317346e5189fb8cd635b986f8c0b' +
      'dd27641c584b778b3a911a80be1c9692ab8e1bbb12839573cce19df183b45835bbb55052f9fc66a1678ef2a36dea7841' +
      '1e6c8d60501b4e60592d13698a943b509185db912e2ea10be06171236b327c71716094c964a68b03377f513a05bcd99c' +
      '1f346583bb052977a10a12adfc758034e5617da4c1276585e5774e1f3b9978b09d0e9c44d3bc86151c43aad185712717' +
      '340223ac381d21150a04294e97bb13bbda21b5a182b6da969e19a7fd072737fa8e880a53c2428e3d049b7d2197405296' +
      'ddb361912a7bcf4827ced611d0c7a7da104dde4322095339f64a61d5bb108ff0bf4d780cae509fb22c256914193ff734' +
      '9042581237d522828824ee3bdfd07fb03f1f942d2ea179fe722f06cc03de5b69859edb06eff389b27dce598445702162' +
      '23593d4ba32d9abac8cd049040ef6534',
    ct:
      'b83aa828d4d62b9a83ceffe1d3d3bb1ef31264643c070c5798927e41fb07914a273f8f96e7826cd5375a283d7da88530' +
      '4c5de0516a0f0654243dc5b97f8bfeb831f68251219aabdd723bc6512041acbaef8af44265524942b902e68ffd23221c' +
      'da70b1b55d776a92d1143ea3a0c475f63ee6890157c7116dae3f62bf72f60acd2bb8cc31ce2ba0de364f52b8ed38c79d' +
      '719715963a5dd3842d8e8b43ab704e4759b5327bf027c63c8fa857c4908d5a8a7b88ac7f2be394d93c3706ddd4e698cc' +
      '6ce370101f4d0213254238b4a2e8821b6e414a1cf20f6c1244b699046f5a01caa0a1a55516300b40d2048c77cc73afba' +
      '79afeea9d2c0118bdf2adb8870dc328c5516cc45b1a2058141039e2c90a110a9e16b318dfb53bd49a126d6b73f215787' +
      '517b8917cc01cabd107d06859854ee8b4f9861c226d3764c87339ab16c3667d2f49384e55456dd40414b70a6af841585' +
      'f4c90c68725d57704ee8ee7ce6e2f9be582dbee985e038ffc346ebfb4e22158b6c84374a9ab4a44e1f91de5aac5197f8' +
      '9bc5e5442f51f9a5937b102ba3beaebf6e1c58380a4a5fedce4a4e5026f88f528f59ffd2db41752b3a3d90efabe46389' +
      '9b7d40870c530c8841e8712b733668ed033adbfafb2d49d37a44d4064e5863eb0af0a08d47b3cc888373bc05f7a33b84' +
      '1bc2587c57eb69554e8a3767b7506917b6b70498727f16eac1a36ec8d8cfaf751549f2277db277e8a55a9a5106b23a02' +
      '06b4721fa9b3048552c5bd5b594d6e247f38c18c591aea7f56249c72ce7b117afcc3a8621582f9cf71787e183dee0936' +
      '7976e98409ad9217a497df888042384d7707a6b78f5f7fb8409e3b535175373461b776002d799cbad62860be70573ecb' +
      'e13b246e0da7e93a52168e0fb6a9756b895ef7f0147a0dc81bfa644b088a9228160c0f9acf1379a2941cd28c06ebc80e' +
      '44e17aa2f8177010afd78a97ce0868d1629ebb294c5151812c583daeb88685220f4da9118112e07041fcc24d5564a99f' +
      'dbde28869fe0722387d7a9a4d16e1cc8555917e09944aa5ebaaaec2cf62693afad42a3f518fce67d273cc6c9fb5472b3' +
      '80e8573ec7de06a3ba2fd5f931d725b493026cb0acbd3fe62d00e4c790d965d7a03a3c0b4222ba8c2a9a16e2ac658f57' +
      '2ae0e746eafc4feba023576f08942278a041fb82a70a595d5bacbf297ce2029898a71e5c3b0d1c6228b485b1ade509b3' +
      '5fbca7eca97b2132e7cb6bc465375146b7dceac969308ac0c2ac89e7863eb8943015b24314cafb9c7c0e85fe543d5665' +
      '8c213632599efabfc1ec49dd8c88547bb2cc40c9d38cbd3099b4547840560531d0188cd1e9c23a0ebee0a03d5577d66b' +
      '1d2bcb4baaf21cc7fef1e03806ca96299df0dfbc56e1b2b43e4fc20c37f834c4af62127e7dae86c3c25a2f696ac8b589' +
      'dec71d595bfbe94b5ed4bc07d800b330796fda89edb77be0294136139354eb8cd37591578f9c600dd9be8ec6219fdd50' +
      '7adf3397ed4d68707b8d13b24ce4cd8fb22851bfe9d632407f31ed6f7cb1600de56f17576740ce2a32fc5145030145cf' +
      'b97e63e0e41d354274a079d3e6fb2e15',
    ss: 'd2df0522128f09dd8e2c92b1e905c793d8f57a54c3da25861f10bf4ca613e384',
  },
  {
    seed: 'badfd6dfaac359a5efbb7bcc4b59d538df9a04302e10c8bc1cbf1a0b3a5120ea',
    eseed:
      '17cda7cfad765f5623474d368ccca8af0007cd9f5e4c849f167a580b14aabdefaee7eef47cb0fca9767be1fda69419df' +
      'b927e9df07348b196691abaeb580b32d',
    pk:
      '0333285fa253661508c9fb444852caa4061636cb060e69943b431400134ae1fbc02287247cb38068bbb89e6714af10a3' +
      'fcda6613acc4b5e4b0d6eb960c302a0253b1f507b596f0884d351da89b01c35543214c8e542390b2bc497967961ef102' +
      '86879c34316e6483b644fc27e8019d73024ba1d1cc83650bb068a5431b33d1221b3d122dc1239010a55cb13782140893' +
      'f30aca7c09380255a0c621602ffbb6a9db064c1406d12723ab3bbe2950a21fe521b160b30b16724cc359754b4c883426' +
      '51333ea9412d5137791cf75558ebc5c54c520dd6c622a059f6b332ccebb9f24103e59a297cd69e4a48a3bfe53a595855' +
      '9e840db5c023f66c10ce23081c2c8261d744799ba078285cfa71ac51f44708d0a6212c3993340724b3ac38f63e82a889' +
      'a4fc581f6b8353cc6233ac8f5394b6cca292f892360570a3031c90c4da3f02a895677390e60c24684a405f69ccf1a7b9' +
      '5312a47c844a4f9c2c4a37696dc10072a87bf41a2717d45b2a99ce09a4898d5a3f6b67085f9a626646bcf369982d4839' +
      '72b9cd7d244c4f49970f766a22507925eca7df99a491d80c27723e84c7b49b633a46b46785a16a41e02c538251622117' +
      '364615d9c2cdaa1687a860c18bfc9ce8690efb2a524cb97cdfd1a4ea661fa7d08817998af838679b07c9db8455e2167a' +
      '67c14d6a347522e89e8971270bec858364b1c1023b82c483cf8a8b76f040fe41c24dec2d49f6376170660605b8038339' +
      '1c4abad1136d874a77ef73b440758b6e7059add20873192e6e372e069c22c5425188e5c240cb3a6e29197ad17e87ec41' +
      'a813af68531f262a6db25bbdb8a15d2ed9c9f35b9f2063890bd26ef09426f225aa1e6008d31600a29bcdf3b10d0bc727' +
      '88d35e25f4976b3ca6ac7cbf0b442ae399b225d9714d0638a864bda7018d3b7c793bd2ace6ac68f4284d10977cc029cf' +
      '203c5698f15a06b162d6c8b4fd40c6af40824f9c6101bb94e9327869ab7efd835dfc805367160d6c8571e3643ac70cba' +
      'd5b96a1ad99352793f5af71705f95126cb4787392e94d808491a2245064ba5a7a30c066301392a6c315336e10dbc9c21' +
      '77c7af382765b6c88eeab51588d01d6a95747f3652dc5b5c401a23863c7a0343737c737c99287a40a90896d4594730b5' +
      '52b910d23244684206f0eb842fb9aa316ab182282a75fb72b6806cea4774b822169c386a58773c3edc8229d85905abb8' +
      '7ac228f0f7a2ce9a497bb5325e17a6a82777a997c036c3b862d29c14682ad325a9600872f3913029a1588648ba590a71' +
      '57809ff740b5138380015c40e9fb90f0311107946f28e5962e21666ad65092a3a60480cd16e61ff7fb5b44b70cf12201' +
      '878428ef8067fceb1e1dcb49d66c773d312c7e53238cb620e126187009472d41036b702032411dc96cb750631df9d994' +
      '52e495deb4300df660c8d35f32b424e98c7ed14b12d8ab11a289ac63c50a24d52925950e49ba6bf4c2c38953c92d60b6' +
      'cd034e575c711ac41bfa66951f62b9392828d7b45aed377ac69c35f1c6b80f388f34e0bb9ce8167eb2bc630382825c39' +
      '6a407e905108081b444ac8a07c2507376a750d18248ee0a81c4318d9a38fc44c3b41e8681f87c34138442659512c4127' +
      '6e1cc8fc4eb66e12727bcb5a9e0e405cdea21538d6ea885ab169050e6b91e1b69f7ed34bcbb48fd4c562a576549f85b5' +
      '28c953926d96ea8a160b8843f1c89c62',
    ct:
      'c93beb22326705699bbc3d1d0aa6339be7a405debe61a7c337e1a91453c097a6f77c130639d1aaeb193175f1a987aa1f' +
      'd789a63c9cd487ebd6965f5d8389c8d7c8cfacbba4b44d2fbe0ae84de9e96fb11215d9b76acd51887b752329c1a3e046' +
      '8ccc49392c1e0f1aad61a73c10831e60a9798cb2e7ec07596b5803db3e243ecbb94166feade0c9197378700f8eb65a43' +
      '502bbac4605992e2de2b906ab30ba401d7e1ff3c98f42cfc4b30b974d3316f331461ac05f43e0db7b41d3da702a4f567' +
      'b6ee7295199c7be92f6b4a47e7307d34278e03c872fb48647c446a64a3937dccd7c6d8de4d34b9dea45a0b065ef15b9e' +
      '94d1b6df6dca7174d9bc9d14c6225e3a78a58785c3fe4e2fe6a0706f3365389e4258fbb61ecf1a1957715982b3f18444' +
      '24e03acd83da7eee50573f6cd3ff396841e9a00ad679da92274129da277833d0524674feea09a98d25b888616f338412' +
      'd8e65e151e65736c8c6fb448c9260fa20e7b2712148bcd3a0853865f50c1fc9e4f201aee3757120e034fd509d954b7a7' +
      '49ff776561382c4cb64cebcbb6aa82d04cd5c2b40395ecaf231bde8334ecfd955d09efa8c6e7935b1cb0298fb8b6740b' +
      'e4593360eed5f129d59d98822a6cea37c57674e919e84d6b90f695fca58e7d29092bd70f7c97c6dfb021b9f87216a627' +
      '1d8b144a364d03b6bf084f972dc59800b14a2c008bbd0992b5b82801020978f2bdddb3ca3367d876cffb3548dab695a2' +
      '9882cae2eb5ba7c847c3c71bd0150fa9c33aac8e6240e0c269b8e295ddb7b77e9c17bd310be65e28c0802136d086777b' +
      'e5652d6f1ac879d3263e9c712d1af736eac048fe848a577d6afaea1428dc71db8c430edd7b584ae6e6aeaf7257aff0fd' +
      '8fe25c30840e30ccfa1d95118ef0f6657367e9070f3d97a2e9a7bae19957bd707b00e31b6b0ebb9d7df4bd22e44c0608' +
      '30a194b5b8288353255b52954ff5905ab2b126d9aa049e44599368c27d6cb033eae5182c2e1504ee4e3745f51488997b' +
      '8f958f0209064f6f44a7e4de5226d5594d1ad9b42ac59a2d100a2f190df873a2e141552f33c923b4c927e8747c6f830c' +
      '441a8bd3c5b371f6b3ab8103ebcfb18543aefc1beb6f776bbfd5344779f4aa23daaf395f69ec31dc046b491f0e5cc9c6' +
      '51dfc306bd8f2105be7bc7a4f4e21957f87278c771528a8740a92e2daefa76a3525f1fae17ec4362a2700988001d8600' +
      '11d6ca3a95f79a0205bcf634cef373a8ea273ff0f4250eb8617d0fb92102a6aa09cf0c3ee2cad1ad96438c8e4dfd6ee0' +
      'fcc85833c3103dd6c1600cd305bc2df4cda89b55ca237a3f9c3f82390074ff30825fc750130ebaf13d0cf7556d2c52a9' +
      '8a4bad39ca5d44aaadeaef775c695e64d06e966acfcd552a14e2df6c63ae541f0fa88fc48263089685704506a21a0385' +
      '6ce65d4f06d54f3157eeabd62491cb4ac7bf029e79f9fbd4c77e2a3588790c710e611da8b2040c76a61507a8020758dc' +
      'c30894ad018fef98e401cc54106e20d94bd544a8f0e1fd0500342d123f618aa8c91bdf6e0e03200693c9651e469aee6f' +
      '91c98bea4127ae66312f4ae3ea155b67',
    ss: 'f2e86241c64d60f6649fbc6c5b7d17180b780a3f34355e64a85749949c45f150',
  },
  {
    seed: 'ef58538b8d23f87732ea63b02b4fa0f4873360e2841928cd60dd4cee8cc0d4c9',
    eseed:
      '22a96188d032675c8ac850933c7aff1533b94c834adbb69c6115bad4692d8619f90b0cdf8a7b9c264029ac185b70b83f' +
      '2801f2f4b3f70c593ea3aeeb613a7f1b',
    pk:
      '36244278824f77c621c660892c1c3886a9560caa52a97c461fd3958a598e749bbc8c7798ac8870bac7318ac2b863000c' +
      'a3b0bdcbbc1ccfcb1a30875df9a76976763247083e646ccb2499a4e4f0c9f4125378ba3da1999538b86f99f2328332c1' +
      '77d1192b849413e65510128973f679d23253850bb6c347ba7ca81b5e6ac4c574565c731740b3cd8c9756caac39fba7ac' +
      '422acc60c6c1a645b94e3b6d21485ebad9c4fe5bb4ea0853670c5246652bff65ce8381cb473c40c1a0cd06b54dcec118' +
      '72b351397c0eaf995bebdb6573000cbe2496600ba76c8cb023ec260f0571e3ec12a9c82d9db3c57b3a99e8701f78db4f' +
      'abc1cc58b1bae02745073a81fc8045439ba3b885581a283a1ba64e103610aabb4ddfe9959e7241011b2638b56ba6a982' +
      'ef610c514a57212555db9a98fb6bcf0e91660ec15dfa66a67408596e9ccb97489a09a073ffd1a0a7ebbe71aa5ff793cb' +
      '91964160703b4b6c9c5390842c2c905d4a9f88111fed57874ba9b03cf611e70486edf539767c7485189d5f1b08e32a27' +
      '4dc24a39c918fd2a4dfa946a8c897486f2c974031b2804aabc81749db430b85311372a3b8478868200b40e043f7bf4a1' +
      'c3a08b0771b431e342ee277410bca034a0c77086c8f702b3aed2b4108bbd3af471633373a1ac74b128b148d1b9412aa6' +
      '6948cac6dc6614681fda02ca86675d2a756003c49c50f06e13c63ce4bc9f321c860b202ee931834930011f485c9af86b' +
      '9f642f0c353ad305c66996b9a136b753973929495f0d8048db75529edcb4935904797ac66605490f66329c3bb36b8573' +
      'a3e00f817b3082162ff106674d11b261baae0506cde7e69fdce93c6c7b59b9d4c759758acf287c2e4c4bfab5170a9236' +
      'daf21bdb6005e92464ee8863f845cf37978ef19969264a516fe992c93b5f7ae7cb6718ac69257d630379e4aac6029cb9' +
      '06f98d91c92d118c36a6d16115d4c8f16066078badd161a65ba51e0252bc358c67cd2c4beab2537e42956e08a39cfccf' +
      '0cd875b5499ee952c83a162c68084f6d35cf92f71ec66baec74ab87e2243160b64df54afb5a07f78ec0f5c5759e5a432' +
      '2bca2643425748a1a97c62108510c44fd9089c5a7c14e57b1b77532800013027cff91922d7c935b4202bb507aa47598a' +
      '6a5a030117210d4c49c174700550ad6f82ad40e965598b86bc575448eb19d70380d465c1f870824c026d74a2522a799b' +
      '7b122d06c83aa64c0974635897261433914fdfb14106c230425a83dc8467ad8234f086c72a47418be9cfb582b1dcfa3d' +
      '9aa45299b79fff265356d8286a1ca2f3c2184b2a70d15289e5b202d03b64c735a867b1154c55533ff61d6c2962770118' +
      '48143bc85a4b823040ae025a29293ab77747d85310078682e0ba0ac236548d905a79494324574d417c7a3457bd5fb525' +
      '3c4876679034ae844d0d05010fec722db5621e3a67a2d58e2ff33b432269169b51f9dcc095b8406dc1864cf0aeb6a213' +
      '2661a38d641877594b3c51892b9364d25c63d637140a2018d10931b0daa5a2f2a405017688c991e586b522f94b1132bc' +
      '7e87a63246475816c8be9c62b731691ab912eb656ce2619225663364701a014b7d0337212caa2ecc731f34438289e0ca' +
      '4590a276802d980056b5d0d316cae2ecfea6d86696a9f161aa90ad47eaad8cadd31ae3cbc1c013747dfee80fb35b5299' +
      'f555dcc2b787ea4f6f16ffdf66952461',
    ct:
      '0d2e38cbf17a2e2e4e0c87a94ca1e7701ae1552e02509b3b00f9c82c39e3fd435b05b91275f47abc9f1021429a26a346' +
      '598cd6cd9efdc8adc1dbc35036d0290bf89733c835309202232f9bf652ea82f3d49280d6e8a3bd3135fb883445ab5b07' +
      '4d949c5350c7c7d6ac59905bdbfce6639da8a9d4b390ecc1dd05522d2956f2d37a05593996e5cb3fd8d5a9eb52417732' +
      'e1ebf545588713b4760227115aab7ada178dadbca583b26cfedba2888a0c95b950bf07f750d7aa8103798aa3470a042c' +
      '0105c6a037de2f9ebc396021b2ba2c16aba696fbac3454dc8e053b8fa55edd45215eeb57a1eab9106fb426b375a9b9e5' +
      'c3419efc7610977e72640f9fd1b2ec337de33c35e5a7581b2aae4d8ee86d2e0ebf82a1350714de50d2d788687878a196' +
      '44ae4e3175e8d59dc90171b3badeff65aeaf600e5e5483a3595fdeb40cbafcbd040c29a2f6900533ae999d24f54dfcef' +
      '748c30313ca447cdddfa57ad78eaa890e90f3f7bf8d116968a5713cc75fd0408f36364fa265c5617039304eaeac4cbee' +
      '6fc49b9fe2276768cdbec2d73a507b543cc028dc1b154b7c2b0412254c466a94a8d6ea3a47e1743469bd45c08f54cf96' +
      '5884be3696e961741ede16e3b1bc4feb93faaef31d911dc0cb3fa90bcda991959a9d2cbc817a5564c5c01177a59e9577' +
      '589ea344d60cf5b0aa39f31863febd54603ca87ad2363c766642a3f52557bcd9e4c05a87665842ba336b83156a677030' +
      'f0bad531a8387a1486a599caa748fcea7bdc1eb63f3cdb97173551ab7c1c36b69acbbdb2ff7a1e7bc70439632ddc67b9' +
      '7f3da1f59b3c1588515957cb8a2f86ab635ce0a78b7cdf24eac3445e8fc8b79ba04da9e903f49a7d912c197a84b4cfab' +
      'c779b97d24788419bcf58035db99717edb9fd1c1df8c4005f700eabba528ddfcbaeda6dd30754f795948a34c9319ab65' +
      '3524b19931c7900c4167988af52292fe902e746b524d20ceffb4339e8f5535f41cf35f0f8ea8b4a7b949c5d2381116b1' +
      '46e9b913a83a3fa1c65ff9468c835fe4114554a6c66a80e1c9a6bb064b380be3c95e5595ec979bf1c85aa938938e3f10' +
      'e72b0c87811969e8ab0d83de0b0604c4016ac3a015e19514089271bdc6ebf2ec56fab6018e44de749b4c36cc235e370d' +
      'a8466dbdc253542a2d704eb3316fd70d5d238cb7eaaf05966d973f62c7ef43b9a806f4ed213ac8099ea15d61a9024441' +
      '60883f6bf441a3e1469945c9b79489ea18390f1ebc83caca10bdb8f2429877b52bd44c94a228ef91c392ef5398c5c839' +
      '82701318ccedab92f7a279c4fddebaa7fe5e986c48b7d8135b3fe4cd15be2004ce73ff86b1e55f8ecd6ba5b8114315f8' +
      'e716ef3ab0a64564a4644651166ebd68b1f783e2e443dbccadfe189368647629f1a12215840b7f1d026de2f665c2eb02' +
      '3ff51a6df160912811ee03444ae4227fb941dc9ec4f31b445006fd384de5e60e0a5061b50cb1202f863090fc05eb814e' +
      '2d42a03586c0b56f533847ac7b8184ce9690bc8dece32a88ca934f541d4cc520fa64de6b6e1c3c8e03db5971a4459922' +
      '27c825590688d203523f527161137334',
    ss: '953f7f4e8c5b5049bdc771d1dffada0dd961477d1a2ae0988baa7ea6898d893f',
  },
];

// ── Helpers ──

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('utf8');
const utf8 = (s: string) => Buffer.from(s, 'utf8');
const fromHex = (s: string) => Buffer.from(s, 'hex');
const assert = (condition: unknown, message: string): void => {
  if (!condition) throw new Error(`generate-a2a-r2-vectors: ${message}`);
};

const PKCS8_X25519 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const SPKI_X25519 = Buffer.from('302a300506032b656e032100', 'hex');
const x25519Private = (sk: Uint8Array) =>
  createPrivateKey({ key: Buffer.concat([PKCS8_X25519, sk]), format: 'der', type: 'pkcs8' });
const x25519PublicOf = (sk: Uint8Array) =>
  (createPublicKey(x25519Private(sk)).export({ format: 'der', type: 'spki' }) as Buffer).subarray(
    12,
  );
const x25519 = (sk: Uint8Array, pk: Uint8Array) =>
  diffieHellman({
    privateKey: x25519Private(sk),
    publicKey: createPublicKey({
      key: Buffer.concat([SPKI_X25519, pk]),
      format: 'der',
      type: 'spki',
    }),
  });

/** The parts of an X-Wing key, recomputed independently of the noble X-Wing (and checked against it). */
function xwingParts(seed: Buffer) {
  const expanded = createHash('shake256', { outputLength: 96 }).update(seed).digest();
  const mlkem = ml_kem768.keygen(expanded.subarray(0, 64));
  const x25519Sk = expanded.subarray(64, 96);
  const x25519Pk = x25519PublicOf(x25519Sk);
  const pk = xwingPublicKey(seed);
  assert(
    pk.equals(Buffer.concat([mlkem.publicKey, x25519Pk])),
    'X-Wing public key is not pk_M ∥ pk_X',
  );
  return {
    seed_hex: hex(seed),
    shake256_expanded_hex: hex(expanded),
    ml_kem_ek_b64: b64(mlkem.publicKey),
    ml_kem_dk_b64: b64(mlkem.secretKey),
    x25519_sk_hex: hex(x25519Sk),
    x25519_pk_hex: hex(x25519Pk),
    public_key_b64: b64(pk),
  };
}

/** One encapsulation, recomputed from its components (ML-KEM-768, X25519, combiner). */
function encapsulationParts(pk: Buffer, eseed: Buffer) {
  const pkM = pk.subarray(0, 1184);
  const pkX = pk.subarray(1184);
  const m = ml_kem768.encapsulate(pkM, eseed.subarray(0, 32));
  const ekX = eseed.subarray(32, 64);
  const ctX = x25519PublicOf(ekX);
  const ssX = x25519(ekX, pkX);
  const ss = xwingCombiner(m.sharedSecret, ssX, ctX, pkX);
  const kem = xwingEncapsulate(pk, eseed);
  assert(kem.sharedSecret.equals(ss), 'X-Wing shared secret differs from its recomputation');
  assert(
    kem.ciphertext.equals(Buffer.concat([m.cipherText, ctX])),
    'X-Wing ciphertext is not ct_M ∥ ct_X',
  );
  return {
    ciphertext: kem.ciphertext,
    sharedSecret: kem.sharedSecret,
    parts: {
      ss_m_hex: hex(m.sharedSecret),
      ss_x_hex: hex(ssX),
      ct_x_hex: hex(ctX),
      pk_x_hex: hex(pkX),
    },
  };
}

function kemRefusal(f: () => unknown): string {
  try {
    f();
  } catch (e) {
    if (e instanceof R2KemError) return e.code;
    throw e;
  }
  throw new Error('generate-a2a-r2-vectors: an X-Wing negative case was accepted');
}

/** u-coordinates whose X25519 output is all zeros for every clamped scalar (RFC 7748 low-order points). */
const LOW_ORDER_U = [
  '0000000000000000000000000000000000000000000000000000000000000000',
  '0100000000000000000000000000000000000000000000000000000000000000',
  'e0eb7a7c3b41b8ae1656e3faf19fc46ada098deb9c32b1fd866205165f49b800',
  '5f9c95bca3508c24b1d0b1559c83ef5b04445cc4581c8e86d8224eddd09f1157',
  'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
  'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f',
];

// ── Sections ──

function xwingSection() {
  const cases = [0, 1].map((i) => {
    const seed = labelledBytes(`xwing seed ${i}`, 32);
    const eseed = labelledBytes(`xwing eseed ${i}`, 64);
    const key = xwingParts(seed);
    const enc = encapsulationParts(Buffer.from(key.public_key_b64, 'base64'), eseed);
    const decapsulated = xwingDecapsulate(enc.ciphertext, seed);
    assert(decapsulated.equals(enc.sharedSecret), 'X-Wing round trip');
    return {
      name: `round_trip_${i}`,
      ...key,
      eseed_hex: hex(eseed),
      ciphertext_b64: b64(enc.ciphertext),
      ss_hex: hex(enc.sharedSecret),
      combiner_inputs: enc.parts,
    };
  });
  const combiner = cases.map((c) => ({ name: c.name, ...c.combiner_inputs, ss_hex: c.ss_hex }));

  const base = cases[0];
  const pk = Buffer.from(base.public_key_b64, 'base64');
  const ct = Buffer.from(base.ciphertext_b64, 'base64');
  const seed = fromHex(base.seed_hex);
  const eseed = fromHex(base.eseed_hex);
  const negative: Array<Record<string, unknown>> = [];
  for (const u of LOW_ORDER_U) {
    const badPk = Buffer.concat([pk.subarray(0, 1184), fromHex(u)]);
    negative.push({
      name: `encapsulate_low_order_pk_x_${u.slice(0, 8)}`,
      operation: 'encapsulate',
      public_key_b64: b64(badPk),
      eseed_hex: base.eseed_hex,
      expected: kemRefusal(() => xwingEncapsulate(badPk, eseed)),
    });
    const badCt = Buffer.concat([ct.subarray(0, 1088), fromHex(u)]);
    negative.push({
      name: `decapsulate_low_order_ct_x_${u.slice(0, 8)}`,
      operation: 'decapsulate',
      ciphertext_b64: b64(badCt),
      seed_hex: base.seed_hex,
      expected: kemRefusal(() => xwingDecapsulate(badCt, seed)),
    });
  }
  const modulus = Buffer.from(pk);
  modulus[0] = 0xff;
  modulus[1] |= 0x0f; // the first 12-bit coefficient of pk_M becomes 4095 ≥ q = 3329
  negative.push({
    name: 'encapsulate_ml_kem_modulus_check',
    operation: 'encapsulate',
    public_key_b64: b64(modulus),
    eseed_hex: base.eseed_hex,
    expected: kemRefusal(() => xwingEncapsulate(modulus, eseed)),
  });
  for (const n of [1215, 1217]) {
    const wrong = Buffer.alloc(n, 1);
    pk.copy(wrong, 0, 0, Math.min(n, 1216));
    negative.push({
      name: `encapsulate_public_key_${n}_bytes`,
      operation: 'encapsulate',
      public_key_b64: b64(wrong),
      eseed_hex: base.eseed_hex,
      expected: kemRefusal(() => xwingEncapsulate(wrong, eseed)),
    });
  }
  for (const n of [1119, 1121]) {
    const wrong = Buffer.alloc(n, 1);
    ct.copy(wrong, 0, 0, Math.min(n, 1120));
    negative.push({
      name: `decapsulate_ciphertext_${n}_bytes`,
      operation: 'decapsulate',
      ciphertext_b64: b64(wrong),
      seed_hex: base.seed_hex,
      expected: kemRefusal(() => xwingDecapsulate(wrong, seed)),
    });
  }
  // The same X25519 point with the high bit set: X25519 masks it, but ct_X enters the combiner as sent.
  const nonCanonical = Buffer.from(ct);
  nonCanonical[1119] |= 0x80;
  const otherSs = xwingDecapsulate(nonCanonical, seed);
  assert(!otherSs.equals(fromHex(base.ss_hex)), 'a non-canonical ct_X must change ss');
  const variants = {
    name: 'decapsulate_ct_x_high_bit_set',
    operation: 'decapsulate',
    ciphertext_b64: b64(nonCanonical),
    seed_hex: base.seed_hex,
    expected_ss_hex: hex(otherSs),
    note: 'accepted, but ss differs from round_trip_0 ss: a re-encoded ct_X breaks Finished in a handshake',
  };
  return { cases, combiner, negative, variants: [variants] };
}

function xwingDraftSection() {
  const vectors = XWING_DRAFT_VECTORS.map((v, i) => {
    const seed = fromHex(v.seed);
    assert(hex(xwingPublicKey(seed)) === v.pk, `draft vector ${i}: pk`);
    const enc = xwingEncapsulate(fromHex(v.pk), fromHex(v.eseed));
    assert(
      hex(enc.ciphertext) === v.ct && hex(enc.sharedSecret) === v.ss,
      `draft vector ${i}: encapsulation`,
    );
    assert(hex(xwingDecapsulate(fromHex(v.ct), seed)) === v.ss, `draft vector ${i}: decapsulation`);
    return { seed_hex: v.seed, eseed_hex: v.eseed, pk_hex: v.pk, ct_hex: v.ct, ss_hex: v.ss };
  });
  return {
    source:
      'draft-connolly-cfrg-xwing-kem-11 (D. Connolly, P. Schwabe, B. Westerbaan, 23/09/2026), Appendix C "Test vectors", ' +
      'https://www.ietf.org/archive/id/draft-connolly-cfrg-xwing-kem-11.txt, copied on 01/12/2026. In the draft sk equals seed.',
    vectors,
  };
}

function hkdfSection() {
  const secret = labelledBytes('hkdf secret', 32);
  const th = labelledBytes('hkdf transcript hash', 32);
  const emptyHash = createHash('sha256').digest();
  const contextOf: Record<string, Buffer> = {
    derived: emptyHash,
    key: Buffer.alloc(0),
    iv: Buffer.alloc(0),
    finished: Buffer.alloc(0),
  };
  const labels = R2_HKDF_LABELS.map((label) => {
    const context = contextOf[label] ?? th;
    const length = label === 'iv' ? 12 : 32;
    return {
      label,
      secret_hex: hex(secret),
      context_hex: hex(context),
      length,
      info_hex: hex(hkdfLabelInfo(label, context, length)),
      output_hex: hex(hkdfExpandLabel(secret, label, context, length)),
    };
  });
  const ikm = labelledBytes('hkdf ikm', 32);
  return {
    prefix: 'dcp-a2a-r2 ',
    labels,
    extract: [
      {
        salt_hex: hex(Buffer.alloc(32)),
        ikm_hex: hex(ikm),
        prk_hex: hex(hkdfExtract(Buffer.alloc(32), ikm)),
      },
      {
        salt_hex: hex(secret),
        ikm_hex: hex(Buffer.alloc(32)),
        prk_hex: hex(hkdfExtract(secret, Buffer.alloc(32))),
      },
    ],
  };
}

function transcriptSection(hello: Buffer) {
  const lengths = [0, 1, 31, 32, 33, 255, 256, 300, 1000];
  const entries = lengths.map((n, i) => labelledBytes(`transcript entry ${i}`, n));
  const th = entries.map((_, k) => hex(transcriptHash(entries.slice(0, k + 1))));
  // The HELLO of the handshake section re-encoded (members reversed, whitespace): e1 is the same.
  const parsed = JSON.parse(text(hello)) as Record<string, unknown>;
  const reversed = Object.fromEntries(Object.entries(parsed).reverse());
  const reencoded = JSON.stringify(reversed, null, 3).replace(/\n/g, '\r\n');
  return {
    entries_hex: entries.map(hex),
    th_hex: th,
    th0_hex: hex(transcriptHash([])),
    hello_reencoded: reencoded,
    hello_reencoded_e1_hex: hex(canonicalBytes(JSON.parse(reencoded))),
    hello_e1_hex: hex(hello),
  };
}

function keyScheduleSection() {
  const ss = labelledBytes('key schedule ss', 32);
  const th = Object.fromEntries(
    [2, 4, 8, 9].map((k) => [k, labelledBytes(`key schedule TH${k}`, 32)]),
  );
  const hs = handshakeSecrets(ss, th[2]);
  const derived = nextExtract(hs.handshakeSecret, Buffer.alloc(32));
  const app = applicationSecrets(derived.secret, th[9]);
  const sid = sessionIdBytes(derived.secret, th[9]);
  const traffic = (s: Buffer) => {
    const t = trafficKeys(s);
    return { key_hex: hex(t.key), iv_hex: hex(t.iv) };
  };
  return {
    ss_hex: hex(ss),
    th2_hex: hex(th[2]),
    th4_hex: hex(th[4]),
    th8_hex: hex(th[8]),
    th9_hex: hex(th[9]),
    hs_hex: hex(hs.handshakeSecret),
    hs_i2r_hex: hex(hs.i2r),
    hs_r2i_hex: hex(hs.r2i),
    hs_i2r_traffic: traffic(hs.i2r),
    hs_r2i_traffic: traffic(hs.r2i),
    finished_key_i_hex: hex(finishedKey(hs.i2r)),
    finished_key_r_hex: hex(finishedKey(hs.r2i)),
    finished_r_hex: hex(finishedMac(hs.r2i, th[4])),
    finished_i_hex: hex(finishedMac(hs.i2r, th[8])),
    derived_salt_hex: hex(derived.salt),
    ms_hex: hex(derived.secret),
    ap_i2r_hex: hex(app.i2r),
    ap_r2i_hex: hex(app.r2i),
    ap_i2r_traffic: traffic(app.i2r),
    ap_r2i_traffic: traffic(app.r2i),
    sid_hex: hex(sid),
    session_id: hex(sid),
  };
}

/** A record sealed with explicit keys (the plaintext object is canonicalized unless raw bytes are given). */
function sealRecord(
  sid: Buffer,
  secret: Buffer,
  direction: R2Direction,
  epoch: number,
  seq: number,
  plaintext: Buffer,
) {
  const { key, iv } = trafficKeys(secret);
  const nonce = recordNonce(iv, seq);
  const aad = recordAad(sid, direction, epoch, seq);
  const ciphertext = aeadSeal(key, nonce, aad, plaintext);
  const record = canonicalBytes({
    type: 'A2A_RECORD',
    session_id: hex(sid),
    epoch,
    seq,
    ciphertext_b64: b64(ciphertext),
  });
  return { key, iv, nonce, aad, record };
}

/** A responder-side session over given application secrets, to replay the record cases. */
function receiver(sid: Buffer, i2r: Buffer, r2i: Buffer): R2Session {
  return r2NewSession({
    role: 'responder',
    sid,
    master: labelledBytes('records master', 32),
    i2r,
    r2i,
    peer: INITIATOR,
    resolvedSecurityTier: 'elevated',
    acceptedCapabilities: [],
    expiresAt: Date.parse(EXPIRES_ISO),
    rekeyInterval: R2_DEFAULTS.rekeyInterval,
    revocationSubjects: { agent_ids: [], kids: [] },
    revocationSource: () => null,
    revocationCheckedAt: NOW,
    maxRevocationAgeSeconds: R2_DEFAULTS.maxRevocationAgeSeconds,
    now: () => NOW,
    random: (n: number) => labelledBytes('records random', n),
  });
}

function outcome(session: R2Session, record: Buffer): string {
  try {
    session.receive(record);
    return 'accept';
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (!code) throw e;
    return code;
  }
}

/** The check each record refusal stands for (informational, contract § 13.5). */
const RECORD_REASONS: Record<string, string> = {
  replayed_record: 'window: this seq was already accepted in this direction and epoch',
  outside_window: 'window: seq below highest − 999 or at highest + 1000 or above',
  bad_sequence: 'header: seq is not an integer in [0, 2^24)',
  unknown_epoch: 'header: epoch is not one the receiver accepts now',
  wrong_session: 'header: session_id is not this session',
  malformed_record:
    'record: not one A2A_RECORD with exactly its five members and valid values (before decryption)',
  record_authentication_failed: 'AES-256-GCM tag (the AAD carries sid, direction, epoch and seq)',
  malformed_plaintext: 'plaintext: not canonical dcp-jcs-v1 bytes of {content_type, sent_at, body}',
  session_closed: 'state: an earlier step closed the session',
};

function recordsSection() {
  const sid = labelledBytes('records sid', 32);
  const i2r = labelledBytes('records ap_i2r', 32);
  const r2i = labelledBytes('records ap_r2i', 32);
  const plain = (contentType: string, body: Record<string, unknown>) =>
    canonicalBytes({ content_type: contentType, sent_at: NOW_ISO, body });
  const positiveInputs: Array<[R2Direction, number, number, Buffer]> = [
    ['i2r', 0, 0, plain('data', { order: { id: 'PO-1', quantity: 3 } })],
    ['r2i', 0, 1, plain('data', { text: 'día ✓ 😀' })],
    ['i2r', 7, 999, plain('data', {})],
    [
      'r2i',
      1,
      16777215,
      plain('close', {
        reason: 'complete',
        final_seq: 16777215,
        audit_summary_hash: `sha256:${'ab'.repeat(32)}`,
      }),
    ],
  ];
  const positive = positiveInputs.map(([direction, epoch, seq, plaintext]) => {
    const s = sealRecord(sid, direction === 'i2r' ? i2r : r2i, direction, epoch, seq, plaintext);
    return {
      direction,
      epoch,
      seq,
      key_hex: hex(s.key),
      iv_hex: hex(s.iv),
      plaintext: text(plaintext),
      nonce_hex: hex(s.nonce),
      aad_hex: hex(s.aad),
      record: text(s.record),
    };
  });

  const i2rRecord = (seq: number, plaintext = plain('data', { n: seq }), epoch = 0) =>
    sealRecord(sid, i2r, 'i2r', epoch, seq, plaintext).record;
  const editRecord = (record: Buffer, edit: (r: Record<string, unknown>) => void) => {
    const r = JSON.parse(text(record)) as Record<string, unknown>;
    edit(r);
    return canonicalBytes(r);
  };
  const flipped = editRecord(i2rRecord(0), (r) => {
    const ct = Buffer.from(r.ciphertext_b64 as string, 'base64');
    ct[0] ^= 0x01;
    r.ciphertext_b64 = b64(ct);
  });
  const scenarios: Array<{
    name: string;
    steps: Array<{ record: Buffer; expected: string; note: string; reason?: string }>;
  }> = [
    {
      name: 'window_and_header',
      steps: [
        { record: i2rRecord(0), expected: 'accept', note: 'seq 0' },
        { record: i2rRecord(0), expected: 'replayed_record', note: 'the same seq again' },
        { record: i2rRecord(5), expected: 'accept', note: 'a gap is allowed' },
        { record: i2rRecord(3), expected: 'accept', note: 'out of order, within the window' },
        { record: i2rRecord(3), expected: 'replayed_record', note: 'seq 3 again' },
        {
          record: i2rRecord(1006),
          expected: 'outside_window',
          note: 'highest is 5: 1006 is 1000 or more ahead',
        },
        {
          record: i2rRecord(1005),
          expected: 'accept',
          note: '999 ahead: accepted; the window now ends at 1005',
        },
        {
          record: i2rRecord(4),
          expected: 'outside_window',
          note: 'more than 999 below the highest (1005)',
        },
        {
          record: i2rRecord(6),
          expected: 'accept',
          note: '999 below the highest (1005): the lowest accepted',
        },
        {
          record: editRecord(i2rRecord(2 ** 24 - 1), (r) => (r.seq = 2 ** 24)),
          expected: 'bad_sequence',
          note: 'seq 2^24',
        },
        {
          record: editRecord(i2rRecord(7), (r) => (r.seq = -1)),
          expected: 'bad_sequence',
          note: 'negative seq',
        },
        {
          record: i2rRecord(7, undefined, 1),
          expected: 'unknown_epoch',
          note: 'epoch 1 is not accepted (no rekey happened)',
        },
        {
          record: editRecord(
            i2rRecord(8),
            (r) => (r.session_id = hex(labelledBytes('other sid', 32))),
          ),
          expected: 'wrong_session',
          note: 'another session',
        },
        {
          record: editRecord(
            i2rRecord(9),
            (r) => (r.session_id = (r.session_id as string).toUpperCase()),
          ),
          expected: 'malformed_record',
          note: 'session_id in upper case',
        },
        {
          record: editRecord(
            i2rRecord(10),
            (r) => (r.session_id = (r.session_id as string).slice(0, 62)),
          ),
          expected: 'malformed_record',
          note: 'session_id of 62 characters',
        },
        {
          record: editRecord(i2rRecord(11), (r) => (r.extra = true)),
          expected: 'malformed_record',
          note: 'an unknown member',
        },
        {
          record: canonicalBytes({
            type: 'A2A_CLOSE',
            session_id: hex(sid),
            reason: 'complete',
            final_sequence: 1,
            audit_summary_hash: `sha256:${'0'.repeat(64)}`,
            timestamp: NOW_ISO,
          }),
          expected: 'malformed_record',
          note: 'a close in clear is not a record: ignored',
        },
        { record: i2rRecord(12), expected: 'accept', note: 'the session is still open' },
      ],
    },
    {
      name: 'reflection',
      steps: [
        {
          record: sealRecord(sid, r2i, 'r2i', 0, 0, plain('data', { n: 0 })).record,
          expected: 'record_authentication_failed',
          note: "the responder's own r2i record sent back to it: the tag fails and the session closes",
        },
        { record: i2rRecord(1), expected: 'session_closed', note: 'nothing more is received' },
      ],
    },
    {
      name: 'tag_flip',
      steps: [
        {
          record: flipped,
          expected: 'record_authentication_failed',
          note: 'one ciphertext bit flipped: the session closes',
        },
        {
          record: i2rRecord(0),
          expected: 'session_closed',
          note: 'the window did not advance, but the session is closed',
        },
      ],
    },
    {
      name: 'non_canonical_plaintext',
      steps: [
        {
          record: i2rRecord(0, utf8(`{"body":{},"content_type":"data", "sent_at":"${NOW_ISO}"}`)),
          expected: 'malformed_plaintext',
          note: 'a space in the plaintext',
        },
      ],
    },
    {
      name: 'unknown_content_type',
      steps: [
        {
          record: i2rRecord(0, plain('telemetry', {})),
          expected: 'protocol_violation',
          note: 'unknown content types end the session',
          reason:
            'content type: not one this side may receive (data, rekey, close for the responder)',
        },
      ],
    },
    {
      name: 'rekey_response_to_responder',
      steps: [
        {
          record: i2rRecord(0, plain('rekey_response', { kem_ciphertext_b64: 'AAAA' })),
          expected: 'protocol_violation',
          note: 'only the responder sends rekey_response',
          reason: 'content type: rekey_response is only received by the initiator',
        },
      ],
    },
  ];
  const negative = scenarios.map((scenario) => {
    const session = receiver(sid, i2r, r2i);
    return {
      name: scenario.name,
      steps: scenario.steps.map((step) => {
        const got = outcome(session, step.record);
        assert(
          got === step.expected,
          `records ${scenario.name}: ${step.note}: expected ${step.expected}, got ${got}`,
        );
        const entry: Record<string, unknown> = {
          record: text(step.record),
          expected: step.expected,
          note: step.note,
        };
        if (step.expected !== 'accept') entry.reason = step.reason ?? RECORD_REASONS[step.expected];
        return entry;
      }),
    };
  });
  return {
    sid_hex: hex(sid),
    session_id: hex(sid),
    ap_i2r_hex: hex(i2r),
    ap_r2i_hex: hex(r2i),
    positive,
    negative: {
      receiver: 'responder (receives i2r, sends r2i), epoch 0 only, a fresh receiver per scenario',
      scenarios: negative,
    },
  };
}

// ── The handshake run ──

interface RunInput {
  initiatorLocal: R2LocalIdentity;
  responderLocal: R2LocalIdentity;
  initiatorPolicy: R2PeerPolicy;
  responderPolicy: R2PeerPolicy;
  initiatorHooks?: R2TestHooks;
  responderHooks?: R2TestHooks;
  /** Rewrites the HELLO in transit (the responder sees the result; the initiator keeps its own). */
  helloInTransit?: (hello: Buffer) => Buffer;
}

const RANDOM = {
  initiatorSeed: labelledBytes('initiator xwing seed', 32),
  initiatorNonce: labelledBytes('initiator nonce', 32),
  responderNonce: labelledBytes('responder nonce', 32),
  responderEseed: labelledBytes('responder eseed', 64),
  rekeySeed: labelledBytes('rekey xwing seed', 32),
  rekeyEseed: labelledBytes('rekey eseed', 64),
};

const MIN_TIER_I = 'elevated' as const;
const MIN_TIER_R = 'standard' as const;
const REQUESTED = ['api_call', 'payments'];

function parties(registry: AlgorithmRegistry, input: RunInput) {
  const traces = { initiator: new Map<string, Buffer>(), responder: new Map<string, Buffer>() };
  const initiator = createR2Initiator({
    registry,
    local: input.initiatorLocal,
    expectedPeer: RESPONDER,
    policy: input.initiatorPolicy,
    minTier: MIN_TIER_I,
    requestedCapabilities: REQUESTED,
  });
  const responder = createR2Responder({
    registry,
    locals: { [RESPONDER.agentId]: input.responderLocal },
    policy: input.responderPolicy,
    minTier: MIN_TIER_R,
  });
  setR2TestHooks(initiator, {
    ...input.initiatorHooks,
    random: replayRandom([RANDOM.initiatorSeed, RANDOM.initiatorNonce, RANDOM.rekeySeed]),
    trace: (n, v) => traces.initiator.set(n, v),
  });
  setR2TestHooks(responder, {
    ...input.responderHooks,
    random: replayRandom([RANDOM.responderNonce, RANDOM.responderEseed, RANDOM.rekeyEseed]),
    trace: (n, v) => traces.responder.set(n, v),
  });
  return { initiator, responder, traces };
}

interface RunResult {
  hello: Buffer;
  helloSeen: Buffer;
  /** A2A_WELCOME, or the A2A_REJECT of the responder. */
  welcome: Buffer;
  confirm?: Buffer;
  /** The established record, or the A2A_REJECT of the responder. */
  established?: Buffer;
  traces: { initiator: Map<string, Buffer>; responder: Map<string, Buffer> };
  failure: { side: 'initiator' | 'responder'; code: string; detail: string } | null;
  initiatorSession?: R2Session;
  responderSession?: R2Session;
}

function initiatorFailure(e: unknown): NonNullable<RunResult['failure']> {
  const code = (e as { code?: string }).code;
  if (!code) throw e;
  return { side: 'initiator', code, detail: (e as Error).message };
}

/** Runs as far as it goes; returns every message and the failure, if any. */
async function run(registry: AlgorithmRegistry, input: RunInput): Promise<RunResult> {
  const { initiator, responder, traces } = parties(registry, input);
  const hello = Buffer.from(initiator.hello());
  const helloSeen = input.helloInTransit ? input.helloInTransit(hello) : hello;
  const welcome = await responder.onHello(helloSeen);
  const out: RunResult = {
    hello,
    helloSeen,
    welcome: Buffer.from(welcome.bytes),
    traces,
    failure: null,
  };
  if (welcome.kind === 'reject')
    return { ...out, failure: { side: 'responder', code: welcome.code, detail: welcome.detail } };
  try {
    out.confirm = Buffer.from(await initiator.onWelcome(welcome.bytes));
  } catch (e) {
    return { ...out, failure: initiatorFailure(e) };
  }
  const established = await responder.onConfirm(out.confirm);
  assert(established.kind !== 'peer_rejected', 'the responder never sees a peer reject here');
  if (established.kind === 'peer_rejected') throw new Error('unreachable');
  out.established = Buffer.from(established.bytes);
  if (established.kind === 'reject')
    return {
      ...out,
      failure: { side: 'responder', code: established.code, detail: established.detail },
    };
  return {
    ...out,
    initiatorSession: initiator.onEstablished(established.bytes),
    responderSession: established.session,
  };
}

const policyOf = (
  cast: Cast,
  overrides: Partial<R2PeerPolicy> = {},
  revocation = snapshotSource(),
) => ({ trust: cast.trust, revocation, now: () => NOW, ...overrides }) as R2PeerPolicy;

const keyJson = (k: SeededKey) => ({
  kid: k.kid,
  alg: k.alg,
  seed_hex: k.seedHex,
  public_key_b64: k.publicKeyB64,
});
const pairKeys = (p: ReturnType<typeof seededPair>) => ({
  classical: keyJson(p.classical),
  pq: keyJson(p.pq),
});

const subjectsJson = (s: RevocationSubjects | undefined) =>
  s && { agent_ids: [...s.agent_ids], kids: [...s.kids] };

async function handshakeSections(cast: Cast) {
  const registry = cast.registry;
  const initiatorRevocation = snapshotSource();
  const responderRevocation = snapshotSource();
  const base: RunInput = {
    initiatorLocal: cast.initiatorLocal,
    responderLocal: cast.responderLocal,
    initiatorPolicy: policyOf(cast, {}, initiatorRevocation),
    responderPolicy: policyOf(cast, {}, responderRevocation),
  };
  const result = await run(registry, base);
  assert(result.failure === null, `the handshake run failed: ${JSON.stringify(result.failure)}`);
  const iSession = result.initiatorSession as R2Session;
  const rSession = result.responderSession as R2Session;
  const ti = result.traces.initiator;
  const tr = result.traces.responder;
  for (const name of [
    'TH1',
    'TH2',
    'TH3',
    'TH4',
    'TH5',
    'TH6',
    'TH7',
    'TH8',
    'TH9',
    'ss',
    'HS',
    'MS',
    'sid',
    'ap_i2r',
    'ap_r2i',
  ]) {
    assert(ti.get(name)?.equals(tr.get(name) as Buffer), `both sides agree on ${name}`);
  }
  const hello = result.hello;
  const welcome = result.welcome;
  const confirm = result.confirm as Buffer;
  const established = result.established as Buffer;

  // The sealed plaintexts, opened again with the traced secrets.
  /** Opens a sealed part or record: nonce = iv XOR seq (seq 0 for the handshake parts). */
  const open = (secret: Buffer, aad: Buffer, sealedB64: string, seq = 0) => {
    const { key, iv } = trafficKeys(secret);
    const plaintext = aeadOpen(key, recordNonce(iv, seq), aad, Buffer.from(sealedB64, 'base64'));
    assert(plaintext, 'a sealed value opens');
    return plaintext as Buffer;
  };
  const welcomeJson = JSON.parse(text(welcome));
  const confirmJson = JSON.parse(text(confirm));
  const welcomePlaintext = open(
    tr.get('hs_r2i') as Buffer,
    tr.get('TH2') as Buffer,
    welcomeJson.sealed_b64,
  );
  const confirmPlaintext = open(
    tr.get('hs_i2r') as Buffer,
    tr.get('TH6') as Buffer,
    confirmJson.sealed_b64,
  );
  const establishedJson = JSON.parse(text(established));
  const establishedPlaintext = open(
    tr.get('ap_r2i') as Buffer,
    recordAad(tr.get('sid') as Buffer, 'r2i', 0, 0),
    establishedJson.ciphertext_b64,
  );

  // Two data records after `established`, one each way.
  const dataI = Buffer.from(iSession.send({ order: { id: 'PO-1', quantity: 3 } }));
  const dataR = Buffer.from(rSession.send({ ack: 'PO-1' }));
  assert(
    JSON.stringify(rSession.receive(dataI).body) === '{"order":{"id":"PO-1","quantity":3}}',
    'data i2r',
  );
  assert(JSON.stringify(iSession.receive(dataR).body) === '{"ack":"PO-1"}', 'data r2i');

  // Rekey in the session: I sends rekey (epoch 0), R answers rekey_response (epoch 0) and switches, I switches.
  const rekey = Buffer.from(iSession.startRekey());
  const answered = rSession.receive(rekey);
  const rekeyResponse = Buffer.from(answered.reply as Uint8Array);
  iSession.receive(rekeyResponse);
  assert(iSession.epoch === 1 && rSession.epoch === 1, 'both sides switched to epoch 1');
  const afterI = Buffer.from(iSession.send({ epoch: 1 }));
  const afterR = Buffer.from(rSession.send({ epoch: 1 }));
  assert(
    rSession.receive(afterI).body.epoch === 1 && iSession.receive(afterR).body.epoch === 1,
    'epoch 1 records',
  );
  const lateR = sealRecord(
    tr.get('sid') as Buffer,
    tr.get('ap_r2i') as Buffer,
    'r2i',
    0,
    3,
    canonicalBytes({ content_type: 'data', sent_at: NOW_ISO, body: { late: true } }),
  );
  assert(
    iSession.receive(lateR.record).body.late === true,
    'an epoch 0 record during the grace period',
  );

  // The rekey secrets recomputed from the two plaintexts.
  const rekeyPlain = open(
    tr.get('ap_i2r') as Buffer,
    recordAad(tr.get('sid') as Buffer, 'i2r', 0, 1),
    JSON.parse(text(rekey)).ciphertext_b64,
    1,
  );
  const responsePlain = open(
    tr.get('ap_r2i') as Buffer,
    recordAad(tr.get('sid') as Buffer, 'r2i', 0, 2),
    JSON.parse(text(rekeyResponse)).ciphertext_b64,
    2,
  );
  const rekeyBody = JSON.parse(text(rekeyPlain)).body;
  const responseBody = JSON.parse(text(responsePlain)).body;
  const rekeyPk = Buffer.from(rekeyBody.kem_share.public_key_b64, 'base64');
  const rekeyEnc = encapsulationParts(rekeyPk, RANDOM.rekeyEseed);
  assert(b64(rekeyEnc.ciphertext) === responseBody.kem_ciphertext_b64, 'rekey ciphertext');
  const thRk = rekeyTranscriptHash(tr.get('sid') as Buffer, 1, rekeyPlain, responsePlain);
  const rekeyDerived = nextExtract(tr.get('MS') as Buffer, rekeyEnc.sharedSecret);
  const next = rekeySecrets(tr.get('MS') as Buffer, rekeyEnc.sharedSecret, thRk);
  const t1 = trafficKeys(next.i2r);
  assert(
    JSON.parse(
      text(
        open(
          next.i2r,
          recordAad(tr.get('sid') as Buffer, 'i2r', 1, 0),
          JSON.parse(text(afterI)).ciphertext_b64,
        ),
      ),
    ).body.epoch === 1,
    'the epoch 1 keys recomputed from the plaintexts open the epoch 1 record',
  );

  const handshake = {
    now: NOW_ISO,
    parties: {
      initiator: {
        human_id: INITIATOR.humanId,
        agent_id: INITIATOR.agentId,
        principal_keys: pairKeys(cast.initiatorPrincipal),
        agent_keys: pairKeys(cast.initiatorAgent),
        signed_bundle: cast.initiatorBundle,
        min_security_tier: MIN_TIER_I,
        requested_capabilities: REQUESTED,
        expected_peer: { human_id: RESPONDER.humanId, agent_id: RESPONDER.agentId },
      },
      responder: {
        human_id: RESPONDER.humanId,
        agent_id: RESPONDER.agentId,
        principal_keys: pairKeys(cast.responderPrincipal),
        agent_keys: pairKeys(cast.responderAgent),
        signed_bundle: cast.responderBundle,
        min_security_tier: MIN_TIER_R,
      },
    },
    trust_set: cast.trust,
    revocation: {
      checked_at: SNAPSHOT_ISO,
      rule: 'every subject asked for is not_revoked, as of checked_at',
      initiator_subjects: subjectsJson(initiatorRevocation.calls[0]),
      responder_subjects: subjectsJson(responderRevocation.calls[0]),
    },
    randomness: {
      initiator: {
        xwing_seed_hex: hex(RANDOM.initiatorSeed),
        xwing: xwingParts(RANDOM.initiatorSeed),
        nonce_bytes_hex: hex(RANDOM.initiatorNonce),
      },
      responder: {
        nonce_bytes_hex: hex(RANDOM.responderNonce),
        eseed_hex: hex(RANDOM.responderEseed),
      },
      ss_hex: hex(tr.get('ss') as Buffer),
    },
    messages: {
      hello: text(hello),
      welcome: text(welcome),
      confirm: text(confirm),
      established: text(established),
    },
    sealed_plaintexts: {
      welcome: text(welcomePlaintext),
      confirm: text(confirmPlaintext),
      established: text(establishedPlaintext),
    },
    transcript_hashes_hex: ['TH1', 'TH2', 'TH3', 'TH4', 'TH5', 'TH6', 'TH7', 'TH8', 'TH9'].map(
      (n) => hex(tr.get(n) as Buffer),
    ),
    secrets: {
      hs_hex: hex(tr.get('HS') as Buffer),
      hs_i2r_hex: hex(tr.get('hs_i2r') as Buffer),
      hs_r2i_hex: hex(tr.get('hs_r2i') as Buffer),
      finished_r_hex: hex(tr.get('finished_R') as Buffer),
      finished_i_hex: hex(tr.get('finished_I') as Buffer),
      ms_hex: hex(tr.get('MS') as Buffer),
      ap_i2r_hex: hex(tr.get('ap_i2r') as Buffer),
      ap_r2i_hex: hex(tr.get('ap_r2i') as Buffer),
      sid_hex: hex(tr.get('sid') as Buffer),
    },
    session_id: iSession.sessionId,
    outcome: {
      initiator_sees: { human_id: iSession.peer.humanId, agent_id: iSession.peer.agentId },
      responder_sees: { human_id: rSession.peer.humanId, agent_id: rSession.peer.agentId },
      resolved_security_tier: iSession.resolvedSecurityTier,
      accepted_capabilities: [...iSession.acceptedCapabilities],
      session_expires_at: JSON.parse(text(establishedPlaintext)).body.session_expires_at,
    },
    records_after: [
      {
        direction: 'i2r',
        epoch: 0,
        seq: 0,
        record: text(dataI),
        body: { order: { id: 'PO-1', quantity: 3 } },
      },
      { direction: 'r2i', epoch: 0, seq: 1, record: text(dataR), body: { ack: 'PO-1' } },
    ],
  };

  const rekeySection = {
    session_id: iSession.sessionId,
    epoch: 0,
    ms0_hex: hex(tr.get('MS') as Buffer),
    initiator_xwing_seed_hex: hex(RANDOM.rekeySeed),
    initiator_xwing: xwingParts(RANDOM.rekeySeed),
    responder_eseed_hex: hex(RANDOM.rekeyEseed),
    ss_hex: hex(rekeyEnc.sharedSecret),
    rekey_record: text(rekey),
    rekey_plaintext: text(rekeyPlain),
    rekey_response_record: text(rekeyResponse),
    rekey_response_plaintext: text(responsePlain),
    th_rk_hex: hex(thRk),
    derived_salt_hex: hex(rekeyDerived.salt),
    ms1_hex: hex(next.master),
    ap_i2r1_hex: hex(next.i2r),
    ap_r2i1_hex: hex(next.r2i),
    ap_i2r1_traffic: { key_hex: hex(t1.key), iv_hex: hex(t1.iv) },
    ap_r2i1_traffic: {
      key_hex: hex(trafficKeys(next.r2i).key),
      iv_hex: hex(trafficKeys(next.r2i).iv),
    },
    records_epoch1: [
      { direction: 'i2r', epoch: 1, seq: 0, record: text(afterI), body: { epoch: 1 } },
      { direction: 'r2i', epoch: 1, seq: 0, record: text(afterR), body: { epoch: 1 } },
    ],
    grace: {
      direction: 'r2i',
      epoch: 0,
      seq: 3,
      record: text(lateR.record),
      note: 'an epoch-0 record received after the switch, within 30 s: accepted',
    },
    function_case: (() => {
      const ms = labelledBytes('rekey function MS', 32);
      const ss = labelledBytes('rekey function ss', 32);
      const sid = labelledBytes('rekey function sid', 32);
      const a = utf8(
        `{"body":{"kem_share":{"public_key_b64":"","suite":"${R2_SUITE}"}},"content_type":"rekey","sent_at":"${NOW_ISO}"}`,
      );
      const b = utf8(
        `{"body":{"kem_ciphertext_b64":""},"content_type":"rekey_response","sent_at":"${NOW_ISO}"}`,
      );
      const th = rekeyTranscriptHash(sid, 5, a, b);
      const s = rekeySecrets(ms, ss, th);
      return {
        ms_n_hex: hex(ms),
        ss_hex: hex(ss),
        sid_hex: hex(sid),
        next_epoch: 5,
        rekey_plaintext: text(a),
        rekey_response_plaintext: text(b),
        th_rk_hex: hex(th),
        derived_salt_hex: hex(nextExtract(ms, ss).salt),
        ms_next_hex: hex(s.master),
        ap_i2r_hex: hex(s.i2r),
        ap_r2i_hex: hex(s.r2i),
      };
    })(),
  };

  const negatives = await negativeCases(cast, base, { hello, welcome, confirm });
  const accepted = await helloAccepted(cast, base, hello);
  return { handshake, rekeySection, negatives, accepted, hello };
}

/** HELLO variants R must accept: unknown offers and extensions are ignored but hashed. */
async function helloAccepted(cast: Cast, base: RunInput, hello: Buffer) {
  const h = JSON.parse(text(hello));
  const variant = canonicalBytes({
    ...h,
    protocols: ['dcp-a2a/r9', R2_PROTOCOL],
    suites: ['XWING_SHA256_CHACHA20POLY1305', R2_SUITE],
    signature_suites: ['ed25519+slh-dsa-192f', R2_SIGNATURE_SUITE],
    extensions: { 'x-example': { anything: [1, 'two', null] } },
  });
  const responder = createR2Responder({
    registry: cast.registry,
    locals: { [RESPONDER.agentId]: base.responderLocal },
    policy: base.responderPolicy,
    minTier: MIN_TIER_R,
  });
  let e1: Buffer | undefined;
  setR2TestHooks(responder, {
    random: replayRandom([RANDOM.responderNonce, RANDOM.responderEseed]),
    trace: (n, v) => n === 'TH1' && (e1 = v),
  });
  const answer = await responder.onHello(variant);
  assert(answer.kind === 'welcome', 'a HELLO with unknown offers and extensions is accepted');
  return [
    {
      name: 'unknown_offers_and_extension',
      hello: text(variant),
      expected: 'welcome',
      th1_hex: hex(e1 as Buffer),
      note: 'TH1 is over C(HELLO): the unknown values and the extension are hashed',
    },
  ];
}

/**
 * The check each handshake negative fails at (informational, contract § 13.5; rules as contract § 7), and a
 * pattern the SDK's own failure message must match, so the generator proves the check.
 */
const NEGATIVE_REASONS: Record<string, [string, RegExp]> = {
  hello_member_altered: [
    'sealed part: AES-256-GCM open fails (AAD TH(2) covers the HELLO the initiator sent)',
    /sealed part does not open/,
  ],
  responder_key_not_in_passport: [
    'rule 4: auth.classical.kid is not a key of the passport',
    /not a key of the passport/,
  ],
  responder_classical_only_auth: [
    'auth: not an ed25519 + ml-dsa-65 pq_over_classical composite signature',
    /pq_over_classical/,
  ],
  responder_wrong_role: [
    'rule 5: the composite signature does not verify over the payload with role "responder"',
    /signature does not verify/,
  ],
  pair_mismatch: [
    'rule 3: the authenticated pair is not the expected pair',
    /not the expected pair/,
  ],
  responder_untrusted_principal: [
    'rule 2: principal not in the trust set (TRUST_PRINCIPAL_UNKNOWN)',
    /TRUST_PRINCIPAL_UNKNOWN/,
  ],
  responder_revoked_handshake_kid: [
    'rule 7: a subject is revoked (REVOCATION_REVOKED)',
    /REVOCATION_REVOKED/,
  ],
  responder_stale_revocation: [
    'rule 7: the snapshot is older than the maximum age (REVOCATION_STALE)',
    /REVOCATION_STALE/,
  ],
  responder_revocation_unavailable: [
    'rule 7: no snapshot (REVOCATION_UNAVAILABLE)',
    /REVOCATION_UNAVAILABLE/,
  ],
  responder_bundle_expired: [
    'rule 1: the bundle does not verify in hybrid_required (session expired)',
    /does not verify in hybrid_required: .*expired/,
  ],
  responder_bundle_for_another_verifier: [
    'rule 6: intended_verifier names another agent',
    /intended for another verifier/,
  ],
  responder_agent_not_allowed: [
    'rule 3: agent_id is not in the allowed list of its principal',
    /may not use agent_id/,
  ],
  welcome_sealed_not_canonical: [
    'sealed plaintext: not canonical (bytes != C(parse(bytes)))',
    /not canonical JSON/,
  ],
  welcome_sealed_duplicate_key: [
    'sealed plaintext: refused by the bytes ingress (duplicate key)',
    /not canonical JSON/,
  ],
  welcome_sealed_non_portable_integer: [
    'sealed plaintext: refused by the bytes ingress (NUMBER_NOT_PORTABLE)',
    /not canonical JSON/,
  ],
  welcome_sealed_lone_surrogate: [
    'sealed plaintext: refused by the bytes ingress (lone surrogate)',
    /not canonical JSON/,
  ],
  welcome_delegation_present: [
    'identity: delegation is not null (refused before rules 1–7)',
    /delegation is not supported/,
  ],
  welcome_finished_flipped: ['rule 5: Finished does not verify', /Finished does not verify/],
  welcome_low_order_ct_x: ['X-Wing decapsulation: all-zero X25519 output', /x25519_zero/],
  hello_r1: ['HELLO: protocol_version present (r1)', /r1 HELLO/],
  hello_without_protocols: ['HELLO: no protocols member', /r1 HELLO/],
  hello_unknown_agent: ['HELLO: responder_agent_id is not hosted', /not hosted/],
  hello_other_kem_suite: [
    'HELLO: kem_share.suite is not XWING_SHA256_AES256GCM',
    /kem_share is not/,
  ],
  hello_low_order_pk_x: ['X-Wing encapsulation: all-zero X25519 output', /x25519_zero/],
  hello_ml_kem_modulus: [
    'X-Wing encapsulation: FIPS 203 § 7.2 modulus check on pk_M',
    /encapsulation_key_check/,
  ],
  confirm_finished_flipped: ['rule 5: Finished does not verify', /Finished does not verify/],
  confirm_wrong_role: [
    'rule 5: the composite signature does not verify over the payload with role "initiator"',
    /signature does not verify/,
  ],
  confirm_delegation_present: [
    'identity: delegation is not null (refused before rules 1–7)',
    /delegation is not supported/,
  ],
  confirm_sealed_not_canonical: [
    'sealed plaintext: not canonical (bytes != C(parse(bytes)))',
    /not canonical JSON/,
  ],
  confirm_untrusted_principal: [
    'rule 2: principal not in the trust set (TRUST_PRINCIPAL_UNKNOWN)',
    /TRUST_PRINCIPAL_UNKNOWN/,
  ],
};

async function negativeCases(
  cast: Cast,
  base: RunInput,
  recorded: { hello: Buffer; welcome: Buffer; confirm: Buffer },
) {
  const registry = cast.registry;
  const attacker = seededPair('attacker agent');
  const expiredBundle = await buildBundle(registry, {
    pair: RESPONDER,
    principalKeys: cast.responderPrincipal,
    agentKeys: cast.responderAgent,
    issued: '2026-11-30T08:00:00Z',
    expires: '2026-12-01T08:00:00Z',
    label: 'expired',
  });
  const addressedBundle = await buildBundle(registry, {
    pair: RESPONDER,
    principalKeys: cast.responderPrincipal,
    agentKeys: cast.responderAgent,
    intendedVerifier: 'agent:someone-else',
    label: 'addressed',
  });
  const onlyI = trustSet(trustedPrincipal(INITIATOR.humanId, cast.initiatorPrincipal));
  const onlyR = trustSet(trustedPrincipal(RESPONDER.humanId, cast.responderPrincipal));
  const flipLast = (b: Buffer) => {
    const c = Buffer.from(b);
    c[c.length - 1] ^= 0x01;
    return c;
  };
  const spaced = (p: Buffer) => utf8(text(p).replace('{"auth":', '{ "auth":'));
  const duplicated = (p: Buffer) =>
    utf8(text(p).replace('{"auth":', '{"finished_b64":"AAAA","auth":'));
  const nonPortable = (p: Buffer) =>
    utf8(text(p).replace('"risk_score":100', '"risk_score":100.0'));
  const loneSurrogate = (p: Buffer) =>
    utf8(text(p).replace('"legal_name":"', '"legal_name":"\\ud800'));
  const withDelegation = (identity: Record<string, unknown>) => ({
    ...identity,
    delegation: { mandate_id: 'mandate:example' },
  });
  const editHello = (edit: (h: Record<string, unknown>) => void) => (hello: Buffer) => {
    const h = JSON.parse(text(hello));
    edit(h);
    return canonicalBytes(h);
  };
  const lowOrderPk = editHello((h) => {
    const pk = Buffer.from((h.kem_share as Record<string, string>).public_key_b64, 'base64');
    pk.fill(0, 1184);
    (h.kem_share as Record<string, string>).public_key_b64 = b64(pk);
  });
  const modulusPk = editHello((h) => {
    const pk = Buffer.from((h.kem_share as Record<string, string>).public_key_b64, 'base64');
    pk[0] = 0xff;
    pk[1] |= 0x0f;
    (h.kem_share as Record<string, string>).public_key_b64 = b64(pk);
  });
  const lowOrderCt = (() => {
    const w = JSON.parse(text(recorded.welcome));
    const ct = Buffer.from(w.kem_ciphertext_b64, 'base64');
    ct.fill(0, 1088);
    w.kem_ciphertext_b64 = b64(ct);
    return canonicalBytes(w);
  })();

  interface Case {
    name: string;
    /** The side that must refuse, and the message it refuses. */
    side: 'initiator' | 'responder';
    step: 'hello' | 'welcome' | 'confirm';
    input: Partial<RunInput>;
    /** For initiator cases: a WELCOME given directly instead of one the responder produces. */
    welcome?: Buffer;
    expected: string;
    /** Configuration of the refusing side that differs from the handshake section. */
    overrides?: Record<string, unknown>;
    note: string;
  }
  const iPolicy = (overrides: Partial<R2PeerPolicy>, revocation = snapshotSource()) => ({
    initiatorPolicy: policyOf(cast, overrides, revocation),
  });
  const rPolicy = (overrides: Partial<R2PeerPolicy>, revocation = snapshotSource()) => ({
    responderPolicy: policyOf(cast, overrides, revocation),
  });
  const cases: Case[] = [
    {
      name: 'hello_member_altered',
      side: 'initiator',
      step: 'welcome',
      input: { helloInTransit: editHello((h) => (h.min_security_tier = 'routine')) },
      expected: 'authentication_failed',
      note: 'min_security_tier lowered in transit: R answers the altered HELLO; at I, TH(2) differs, so the sealed part does not open',
    },
    {
      name: 'responder_key_not_in_passport',
      side: 'initiator',
      step: 'welcome',
      input: {
        responderLocal: {
          ...cast.responderLocal,
          classicalKey: localIdentity(RESPONDER, cast.responderBundle, attacker).classicalKey,
        },
      },
      expected: 'authentication_failed',
      note: 'R signs with an Ed25519 key that is not in its passport (rule 4)',
    },
    {
      name: 'responder_classical_only_auth',
      side: 'initiator',
      step: 'welcome',
      input: { responderHooks: { classicalOnlyAuth: true } },
      expected: 'authentication_failed',
      note: 'auth is classical_only (pq null)',
    },
    {
      name: 'responder_wrong_role',
      side: 'initiator',
      step: 'welcome',
      input: { responderHooks: { role: 'initiator' } },
      expected: 'authentication_failed',
      note: 'R signs role "initiator" (rule 5)',
    },
    {
      name: 'pair_mismatch',
      side: 'initiator',
      step: 'welcome',
      input: {},
      overrides: { expected_peer: { human_id: 'human:other-corp', agent_id: RESPONDER.agentId } },
      expected: 'authentication_failed',
      note: 'R is trusted, but I expected agent_id under another human_id (rule 3)',
    },
    {
      name: 'responder_untrusted_principal',
      side: 'initiator',
      step: 'welcome',
      input: iPolicy({ trust: onlyI }),
      overrides: { trust_set: onlyI },
      expected: 'admission_failed',
      note: "R's principal is not in I's trust set (rule 2)",
    },
    {
      name: 'responder_revoked_handshake_kid',
      side: 'initiator',
      step: 'welcome',
      input: iPolicy({}, snapshotSource({ revokedKids: [cast.responderAgent.classical.kid] })),
      overrides: { revoked_kids: [cast.responderAgent.classical.kid] },
      expected: 'admission_failed',
      note: "R's Ed25519 handshake key is revoked in the snapshot (rule 7)",
    },
    {
      name: 'responder_stale_revocation',
      side: 'initiator',
      step: 'welcome',
      input: iPolicy({}, snapshotSource({ checkedAt: '2026-12-01T09:54:59Z' })),
      overrides: { revocation_checked_at: '2026-12-01T09:54:59Z' },
      expected: 'admission_failed',
      note: 'the snapshot is 301 s old (rule 7)',
    },
    {
      name: 'responder_revocation_unavailable',
      side: 'initiator',
      step: 'welcome',
      input: iPolicy({ revocation: () => null }),
      overrides: { revocation: null },
      expected: 'admission_failed',
      note: 'the revocation source returns null (rule 7)',
    },
    {
      name: 'responder_bundle_expired',
      side: 'initiator',
      step: 'welcome',
      input: { responderLocal: localIdentity(RESPONDER, expiredBundle, cast.responderAgent) },
      expected: 'admission_failed',
      note: "R's bundle session ended at 08:00 (rule 1)",
    },
    {
      name: 'responder_bundle_for_another_verifier',
      side: 'initiator',
      step: 'welcome',
      input: { responderLocal: localIdentity(RESPONDER, addressedBundle, cast.responderAgent) },
      expected: 'admission_failed',
      note: 'intended_verifier names another agent (rule 6)',
    },
    {
      name: 'responder_agent_not_allowed',
      side: 'initiator',
      step: 'welcome',
      input: iPolicy({ allowedAgentIds: { [RESPONDER.humanId]: ['agent:acme-other'] } }),
      overrides: { allowed_agent_ids: { [RESPONDER.humanId]: ['agent:acme-other'] } },
      expected: 'authentication_failed',
      note: 'the principal may only use another agent_id (rule 3)',
    },
    {
      name: 'welcome_sealed_not_canonical',
      side: 'initiator',
      step: 'welcome',
      input: { responderHooks: { plaintext: spaced } },
      expected: 'authentication_failed',
      note: 'a space in the sealed plaintext',
    },
    {
      name: 'welcome_sealed_duplicate_key',
      side: 'initiator',
      step: 'welcome',
      input: { responderHooks: { plaintext: duplicated } },
      expected: 'authentication_failed',
      note: 'finished_b64 twice in the sealed plaintext',
    },
    {
      name: 'welcome_sealed_non_portable_integer',
      side: 'initiator',
      step: 'welcome',
      input: { responderHooks: { plaintext: nonPortable } },
      expected: 'authentication_failed',
      note: '100.0 in the sealed plaintext',
    },
    {
      name: 'welcome_sealed_lone_surrogate',
      side: 'initiator',
      step: 'welcome',
      input: { responderHooks: { plaintext: loneSurrogate } },
      expected: 'authentication_failed',
      note: 'a lone surrogate escape in the sealed plaintext',
    },
    {
      name: 'welcome_delegation_present',
      side: 'initiator',
      step: 'welcome',
      input: { responderHooks: { identity: withDelegation } },
      expected: 'mandate_verification_failed',
      note: 'delegation is refused in this implementation',
    },
    {
      name: 'welcome_finished_flipped',
      side: 'initiator',
      step: 'welcome',
      input: { responderHooks: { finished: flipLast } },
      expected: 'authentication_failed',
      note: "one bit of R's Finished flipped",
    },
    {
      name: 'welcome_low_order_ct_x',
      side: 'initiator',
      step: 'welcome',
      input: {},
      welcome: lowOrderCt,
      expected: 'authentication_failed',
      note: 'ct_X all zeros: the X25519 output is all zeros and I aborts before opening',
    },
    {
      name: 'hello_r1',
      side: 'responder',
      step: 'hello',
      input: { helloInTransit: editHello((h) => (h.protocol_version = '2.0')) },
      expected: 'unsupported_protocol',
      note: 'an r1 HELLO is answered with unsupported_protocol, never with r1',
    },
    {
      name: 'hello_without_protocols',
      side: 'responder',
      step: 'hello',
      input: { helloInTransit: editHello((h) => delete h.protocols) },
      expected: 'unsupported_protocol',
      note: 'no protocols member',
    },
    {
      name: 'hello_unknown_agent',
      side: 'responder',
      step: 'hello',
      input: { helloInTransit: editHello((h) => (h.responder_agent_id = 'agent:not-hosted')) },
      expected: 'unknown_agent',
      note: 'responder_agent_id is not hosted',
    },
    {
      name: 'hello_other_kem_suite',
      side: 'responder',
      step: 'hello',
      input: {
        helloInTransit: editHello(
          (h) => ((h.kem_share as Record<string, string>).suite = 'XWING_SHA256_CHACHA20POLY1305'),
        ),
      },
      expected: 'unsupported_suite',
      note: 'kem_share is for a suite R does not support',
    },
    {
      name: 'hello_low_order_pk_x',
      side: 'responder',
      step: 'hello',
      input: { helloInTransit: lowOrderPk },
      expected: 'unsupported_suite',
      note: 'pk_X all zeros: the X25519 output is all zeros',
    },
    {
      name: 'hello_ml_kem_modulus',
      side: 'responder',
      step: 'hello',
      input: { helloInTransit: modulusPk },
      expected: 'unsupported_suite',
      note: 'pk_M fails the FIPS 203 § 7.2 check',
    },
    {
      name: 'confirm_finished_flipped',
      side: 'responder',
      step: 'confirm',
      input: { initiatorHooks: { finished: flipLast } },
      expected: 'authentication_failed',
      note: "one bit of I's Finished flipped",
    },
    {
      name: 'confirm_wrong_role',
      side: 'responder',
      step: 'confirm',
      input: { initiatorHooks: { role: 'responder' } },
      expected: 'authentication_failed',
      note: 'I signs role "responder"',
    },
    {
      name: 'confirm_delegation_present',
      side: 'responder',
      step: 'confirm',
      input: { initiatorHooks: { identity: withDelegation } },
      expected: 'mandate_verification_failed',
      note: 'delegation is refused in this implementation',
    },
    {
      name: 'confirm_sealed_not_canonical',
      side: 'responder',
      step: 'confirm',
      input: { initiatorHooks: { plaintext: spaced } },
      expected: 'authentication_failed',
      note: 'a space in the sealed plaintext',
    },
    {
      name: 'confirm_untrusted_principal',
      side: 'responder',
      step: 'confirm',
      input: rPolicy({ trust: onlyR }),
      overrides: { trust_set: onlyR },
      expected: 'admission_failed',
      note: "I's principal is not in R's trust set",
    },
  ];

  const out: Array<Record<string, unknown>> = [];
  for (const c of cases) {
    const input: RunInput = { ...base, ...c.input };
    let result: Pick<RunResult, 'failure' | 'welcome'> & Partial<RunResult>;
    if (c.welcome) {
      const { initiator } = parties(registry, input);
      initiator.hello();
      let failure: RunResult['failure'] = null;
      try {
        await initiator.onWelcome(c.welcome);
      } catch (e) {
        failure = initiatorFailure(e);
      }
      result = { failure, welcome: c.welcome };
    } else if (c.overrides?.expected_peer) {
      const initiator = createR2Initiator({
        registry,
        local: input.initiatorLocal,
        expectedPeer: { humanId: 'human:other-corp', agentId: RESPONDER.agentId },
        policy: input.initiatorPolicy,
        minTier: MIN_TIER_I,
        requestedCapabilities: REQUESTED,
      });
      setR2TestHooks(initiator, {
        random: replayRandom([RANDOM.initiatorSeed, RANDOM.initiatorNonce]),
      });
      assert(Buffer.from(initiator.hello()).equals(recorded.hello), 'pair_mismatch: same HELLO');
      let failure: RunResult['failure'] = null;
      try {
        await initiator.onWelcome(recorded.welcome);
      } catch (e) {
        failure = initiatorFailure(e);
      }
      result = { failure, welcome: recorded.welcome };
    } else {
      result = await run(registry, input);
    }
    const failure = result.failure;
    const [reason, detail] = NEGATIVE_REASONS[c.name] ?? ['', /^$/];
    assert(
      failure && failure.side === c.side && failure.code === c.expected,
      `${c.name}: expected ${c.side} ${c.expected}, got ${JSON.stringify(failure)}`,
    );
    // The informational reason states the check that fails; the SDK's own message must show that check.
    assert(
      reason !== '' && detail.test((failure as { detail: string }).detail),
      `${c.name}: fails at another check: ${failure?.detail}`,
    );
    const entry: Record<string, unknown> = {
      name: c.name,
      side: c.side,
      step: c.step,
      expected_code: c.expected,
      note: c.note,
      reason,
    };
    if (c.overrides) entry.overrides = c.overrides;
    if (c.step === 'hello') {
      entry.hello = text(result.helloSeen as Buffer);
      entry.expected_reject = text(result.welcome as Buffer);
    } else if (c.step === 'welcome') {
      const welcome = result.welcome as Buffer;
      if (welcome.equals(recorded.welcome)) entry.welcome_is_handshake_welcome = true;
      else entry.welcome = text(welcome);
      if (c.input.helloInTransit) entry.hello_seen_by_responder = text(result.helloSeen as Buffer);
    } else {
      assert(
        (result.welcome as Buffer).equals(recorded.welcome),
        `${c.name}: the WELCOME is the handshake one`,
      );
      entry.confirm = text(result.confirm as Buffer);
      entry.expected_reject = text(result.established as Buffer);
    }
    out.push(entry);
  }
  return out;
}

// ── The file ──

const DESCRIPTION = {
  summary:
    'Vectors for the DCP-04 handshake revision 2 (dcp-a2a/r2): docs/proposals/a2a-handshake-r2 and its implementation contract. ' +
    'Written by sdks/typescript/src/__tests__/generate-a2a-r2-vectors.ts from the TypeScript SDK; deterministic (keys derived from public names, ' +
    'ML-DSA-65 signed without randomness, fixed randomness and clock), so a second run writes the same bytes. Every key here is a test key. ' +
    'Byte strings are lowercase hex (*_hex) or canonical padded base64 (*_b64); messages and plaintexts are JSON texts whose UTF-8 bytes are the ' +
    'bytes on the wire.',
  xwing:
    'X-Wing as draft-connolly-cfrg-xwing-kem-11, plus the two DCP refusals. cases: seed → public key; (public key, eseed) → ciphertext, ss; ' +
    '(ciphertext, seed) → ss. Each case also gives the parts for libraries without seeded ML-KEM: shake256_expanded_hex = SHAKE256(seed, 96), ' +
    'ml_kem_ek_b64 / ml_kem_dk_b64 = ML-KEM-768.KeyGen(d ∥ z = expanded[0:64]) (dk is the 2400-byte FIPS 203 decapsulation key), ' +
    'x25519_sk_hex = expanded[64:96] (before clamping) and x25519_pk_hex. combiner: (ss_M, ss_X, ct_X, pk_X) → ss = ' +
    'SHA3-256(ss_M ∥ ss_X ∥ ct_X ∥ pk_X ∥ 5c2e2f2f5e5c). negative: each must be refused, expected names the reason ' +
    '(x25519_zero: an all-zero X25519 output, in encapsulation or decapsulation; encapsulation_key_check: FIPS 203 § 7.2; wrong_size). ' +
    'variants: a ct_X with the high bit set is accepted by X25519 but changes ss.',
  xwing_draft: 'The test vectors of the X-Wing draft itself, copied with attribution (source).',
  hkdf_labels:
    'HKDF-Expand-Label(S, L, Ctx, N) = HKDF-Expand(S, u16be(N) ∥ u8(len("dcp-a2a-r2 " ∥ L)) ∥ "dcp-a2a-r2 " ∥ L ∥ u8(len(Ctx)) ∥ Ctx, N) ' +
    'for every label, with info_hex given; extract: HKDF-Extract(salt, ikm).',
  transcript:
    'TH(k) = SHA-256("dcp-a2a-r2 transcript" ∥ 0x00 ∥ Σ u32be(len(e_j)) ∥ e_j) over entries_hex[0..k-1]; th_hex[k-1] = TH(k); th0_hex = TH(0). ' +
    'hello_reencoded is the handshake HELLO with reversed members, indentation and CRLF: its e1 = C(parse(bytes)) equals the canonical HELLO.',
  key_schedule:
    'From ss and fixed TH(2), TH(4), TH(8), TH(9): HS, hs_i2r, hs_r2i, their traffic key/iv, finished keys and MACs, the "derived" salt, MS, ' +
    'ap_i2r, ap_r2i, their key/iv, sid and session_id.',
  records:
    'positive: (key, iv from ap_*; sid; direction; epoch; seq; plaintext) → nonce = iv XOR (0^32 ∥ u64be(seq)), ' +
    'AAD = "dcp-a2a-r2 record" ∥ 0x00 ∥ sid ∥ u8(1 i2r | 2 r2i) ∥ u32be(epoch) ∥ u64be(seq), and the A2A_RECORD (AES-256-GCM, ct ∥ tag). ' +
    'negative: a fresh responder-side receiver per scenario (receives i2r with the keys of ap_i2r_hex, epoch 0 only, window 1000); deliver the ' +
    'steps in order, each accepted or refused with the code given. Codes: replayed_record, outside_window, bad_sequence (not an integer in ' +
    '[0, 2^24)), unknown_epoch, wrong_session, malformed_record (refused before decryption, the session stays open); ' +
    'record_authentication_failed, malformed_plaintext, protocol_violation (the session closes); session_closed afterwards. ' +
    'Each refused step has an informational `reason`: the check that fails.',
  handshake:
    'One full run at `now` with the fixed parties, trust set and revocation snapshot (every subject not_revoked, checked_at given). ' +
    'Randomness: the initiator calls random(32) for its X-Wing seed, then random(32) for its nonce (nonce = hex of those bytes); the responder ' +
    'calls random(32) for its nonce, then random(64) for the encapsulation randomness. Replay as the initiator: build the same HELLO from ' +
    'randomness.initiator (byte-identical: it has no signature), process messages.welcome, then messages.established; the CONFIRM you produce ' +
    'differs from messages.confirm unless your ML-DSA-65 signs deterministically (FIPS 204 hedged=false), which these vectors use. Replay as the ' +
    'responder: process messages.hello with randomness.responder (or, without deterministic encapsulation, take ss_hex and the recorded ' +
    'messages.welcome as the responder state: the transcript is e1 = C(HELLO), e2 = C(WELCOME without sealed_b64), e3..e5 from ' +
    'sealed_plaintexts.welcome), then messages.confirm must be accepted and produce the same established record when sent at `now`. ' +
    'randomness.initiator.xwing gives the expanded key parts (ml_kem_dk_b64 etc.) for decapsulation without seeded ML-KEM. Signatures are ' +
    'verify-only for consumers whose ML-DSA is randomized. revocation.*_subjects are the subjects each side asked for (agent id; every verified ' +
    'signer kid of the bundle and both handshake kids, sorted). records_after: one data record each way after `established`.',
  handshake_negative:
    'Mutations of the handshake run; each must fail on `side` at `step` with expected_code. Initiator cases: the initiator runs as in the handshake ' +
    '(same HELLO and randomness, with `overrides` applied to its configuration) and receives `welcome` (or messages.welcome when ' +
    'welcome_is_handshake_welcome); it raises the code and sends nothing. Responder cases at step hello: the responder receives `hello` and ' +
    'answers expected_reject. Responder cases at step confirm: the responder state is that of the handshake run (messages.hello, ' +
    'messages.welcome, ss_hex), with `overrides` applied; it receives `confirm` and answers expected_reject. overrides: expected_peer, ' +
    'trust_set, revoked_kids (those kids revoked, everything else not_revoked), revocation_checked_at, revocation null (source unavailable), ' +
    'allowed_agent_ids. Each case has an informational `reason`: the check that fails (contract § 7 rule numbers); ' +
    'consumers check expected_code and may ignore the reason.',
  hello_accepted:
    'HELLO variants the responder must accept; th1_hex is TH(1) over C(HELLO), so ignored offers and extensions are hashed.',
  rekey:
    'The rekey of the handshake session at epoch 0 → 1: the initiator calls random(32) for the new X-Wing seed, the responder random(64) for ' +
    'the encapsulation. TH_rk = SHA-256("dcp-a2a-r2 rekey" ∥ 0x00 ∥ sid ∥ u32be(n+1) ∥ u32be(len(C(rekey))) ∥ C(rekey) ∥ ' +
    'u32be(len(C(rekey_response))) ∥ C(rekey_response)) over the two whole plaintexts; MS[n+1] = HKDF-Extract(Derive-Secret(MS[n], "derived", ' +
    'H("")), ss); ap_*[n+1] = Derive-Secret(MS[n+1], "i ap traffic" | "r ap traffic", TH_rk). records_epoch1 are accepted after the switch; ' +
    'grace is an epoch-0 record accepted within 30 s of the switch. initiator_xwing gives the expanded parts of the new X-Wing key (ml_kem_dk_b64 etc.) and ss_hex the new shared secret, for consumers that cannot encapsulate or generate keys from a seed. function_case: the same derivation from fixed inputs.',
};

export async function generateA2aR2Vectors(): Promise<Record<string, unknown>> {
  const cast = await buildCast();
  const sections = await handshakeSections(cast);
  return {
    _description: DESCRIPTION,
    constants: {
      protocol: R2_PROTOCOL,
      suite: R2_SUITE,
      signature_suite: R2_SIGNATURE_SUITE,
      signature_context: 'DCP-AI.v2.A2AHandshake',
      labels: {
        prefix: 'dcp-a2a-r2 ',
        transcript: 'dcp-a2a-r2 transcript',
        record: 'dcp-a2a-r2 record',
        rekey: 'dcp-a2a-r2 rekey',
      },
      times: {
        now: NOW_ISO,
        issued: ISSUED_ISO,
        expires: EXPIRES_ISO,
        keys_created: KEYS_CREATED_ISO,
        agent_keys_expire: AGENT_KEYS_EXPIRE_ISO,
      },
    },
    xwing: xwingSection(),
    xwing_draft: xwingDraftSection(),
    hkdf_labels: hkdfSection(),
    transcript: transcriptSection(sections.hello),
    key_schedule: keyScheduleSection(),
    records: recordsSection(),
    handshake: sections.handshake,
    handshake_negative: sections.negatives,
    hello_accepted: sections.accepted,
    rekey: sections.rekeySection,
  };
}

export const serializeVectors = (vectors: unknown): string =>
  `${JSON.stringify(vectors, null, 2)}\n`;

async function main() {
  const fresh = serializeVectors(await generateA2aR2Vectors());
  if (process.argv.includes('--check')) {
    const committed = readFileSync(A2A_R2_VECTORS_PATH, 'utf8');
    if (committed !== fresh) {
      console.error('a2a_r2_vectors.json differs from its generator');
      process.exit(1);
    }
    console.log('a2a_r2_vectors.json matches its generator');
    return;
  }
  writeFileSync(A2A_R2_VECTORS_PATH, fresh);
  console.log(`wrote ${A2A_R2_VECTORS_PATH} (${fresh.length} bytes)`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
