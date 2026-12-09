# Guide du compilateur Javapurs

Ce guide décrit le chemin de production du compilateur Javapurs, disponible sous
forme de **binaire natif autonome** (`bin/javapurs-native`, embarquant
[mu](https://github.com/0x000000000000000000001/mu), PBO et la génération Java ;
zéro Node.js, zéro `purs` externe) ainsi qu'en hôte Node.js optionnel
(`JAVAPURS_JS=1`). Les références historiques de validation figurent dans le
[registre de validation](testing.md#validation-m18). La
[carte du code](code-map.md) donne l’index des modules et des artefacts ; le
[guide de reprise et d'entretien](maintenance.md) complète cette carte par les
interfaces de compatibilité, le statut des artefacts et les points ouverts.

## Se repérer dans le workspace

```text
htdocs/
├── mu/                                      frontend PureScript embarqué (mu)
├── purescript/                              fork Haskell TAST (optionnel, --from-corefn / tests)
├── purescript-backend-optimizer-javapurs/   dépendance locale PBO
├── javapurs/
│   ├── todo.md                              plan de travail actif du workspace
│   ├── javapurs/                            dépôt de ce guide
│   │   ├── bin/                             lancement (natif par défaut / JS), build et runners
│   │   ├── src/Main.purs                    entrée du compilateur
│   │   ├── src/Javapurs/                    pilote, frontend mu, traduction, analyses et rendu
│   │   ├── test/                            régressions directes Node/Java
│   │   ├── tests/runner/                    workspace des fixtures PureScript
│   │   └── tools/                           build natif, sélection, workspaces et processus de test
│   └── javapurs-*/                          bibliothèques et FFI Java
└── b8x/                                     application d'intégration
```

Les liens vers les dépôts voisins suivent ce layout local. Le
[spago.yaml du compilateur](../spago.yaml) référence PBO et
`javapurs-foreign-object` par chemin ; les ports applicatifs sont sélectionnés
dans la configuration Spago de chaque application. Le
[workspace des fixtures](../tests/runner/spago.yaml) en donne un exemple.

### Deux compilations et leurs fichiers

| Emplacement | Producteur et rôle |
| --- | --- |
| Compilateur natif : `bin/javapurs-native` | `bash tools/build-native.sh` compile `mu` + PBO + Javapurs en un exécutable autonome via `gopurs` et Go (sélectionné par défaut par `bin/javapurs`). |
| Compilateur Node (optionnel) : `output/Main/index.js` et `output/Javapurs.*/` | `./bin/build` vérifie les packages/outils et une sonde TAST, puis exécute `spago build` dans son propre checkout ; sélectionné via `JAVAPURS_JS=1` ou en repli si `bin/javapurs-native` est absent. |
| Application (mode autonome `mu`) : `output/.mu-cache` | Le frontend embarqué `mu` (`Javapurs.Frontend.*`) compile directement les `.purs` en mémoire sans écrire de `corefn.json` (sauf `--emit-tcorefn`). |
| Application (mode `--from-corefn`) : `output/<Module>/corefn.json` | Un producteur TAST externe (`mu` autonome ou le fork PureScript) produit l'entrée enrichie lue par PBO. |
| Application : `.purmeta/<Module>.purmeta` | PBO conserve des implémentations optimisées pour les dépendances ; certaines suites peuvent examiner ces caches. |
| Application : `output/java/` (ou `<input>/java`, ou `--java-output`) | Javapurs publie les classes de modules, helpers, FFI insérée, launcher et manifeste de propriété. |
| Répertoire passé à `javac -d`, habituellement `output/java/classes/` | `javac` produit les `.class` exécutés par la JVM ; le backend ne choisit pas cette destination. |

Le nom `output/` désigne donc le build de l'outil quand on travaille dans son
dépôt, et les artefacts applicatifs TAST/Java quand on lance cet outil depuis une application.
Les runners Node choisissent séparément JDK de compilation, cible Java (17 par
défaut) et JVM d'exécution ; la [configuration et matrice](testing.md#build-jdk-cible-et-jvm)
documente les variables et les parcours réellement mesurés.
Reconstruire l'outil après modification de ses sources ou de PBO :
[bin/javapurs.js](../bin/javapurs.js) importe directement le `Main` déjà construit.

Le [parcours d'installation source](installation.md) reconstruit aussi le fork
PureScript épinglé, exporte les sources du backend sans son `output/` suivi,
et relève binaires, versions et SHA-256. `bin/build` compile une sonde de capacités
avant le build : un numéro `purs --version` identique ne suffit pas à reconnaître
le TAST attendu. Ce contrôle ne valide pas rétroactivement les caches applicatifs.

Le [statut des fichiers](maintenance.md#statut-des-fichiers-et-des-sorties)
précise les sorties actuellement suivies dans Git, les workspaces temporaires
et les sauvegardes historiques retirées avec leur procédure de restauration.

## Suivre une compilation

### 1. Entrée et configuration

[bin/javapurs](../bin/javapurs) exécute par défaut le binaire natif
`bin/javapurs-native` lorsqu'il est présent. Avec `JAVAPURS_JS=1` (ou si le
binaire natif est absent), il démarre Node avec `--expose-gc`, une pile de
65 536 Kio et un heap maximal de `JAVAPURS_HEAP` Mio (16 384 par défaut), via
`bin/javapurs.js` puis [Main.main](../src/Main.purs). Les deux hôtes embarquent
`mu`, PBO et le générateur Java et exécutent le même pilote.

`Main` lit les arguments CLI, appelle
[Config.parseArgs](../src/Javapurs/Config.purs) et traite son résultat
`Either String Command` : diagnostic/code 2, aide/code 0, ou compilation.
Il lance [Driver.compile](../src/Javapurs/Driver.purs) sous la mesure `backend total`
et convertit les erreurs de compilation/I/O en code 1.
La configuration nomme les chemins, le module principal, les options du frontend
`mu`, la limite PBO et les options du pipeline. `CodegenOptions` est aussi le
type de l'entrée complète de `CodeGen` ; `PipelineOptions` lui ajoute le choix
du chunking.

La [table des options](#options-du-compilateur) ci-dessous correspond à `Config`.
Les arguments inconnus, valeurs manquantes/vides, répétitions (hors options
répétables `--sources` et `--censor-codes`) et conflits échouent
avant compilation. Les options à valeur acceptent `--nom valeur` et `--nom=valeur`.
`--main` vaut `Main` par défaut ; `--no-main` sélectionne explicitement une
bibliothèque. Les deux options sont exclusives.

#### Options du compilateur

| Option | Rôle |
| --- | --- |
| `--help` | Affiche l'aide sans lire d'entrées ni écrire de fichiers. |
| `--input DIR` | Lit les fichiers TAST/CoreFn ou le cache depuis `DIR` (défaut : `output`). |
| `--output DIR` | Alias de `--input`, notamment passé par Spago. |
| `--java-output DIR` | Écrit les sources Java et le manifeste dans `DIR` (défaut : `<input>/java`). |
| `--main MODULE` | Sélectionne le module d'entrée portant un `main` exporté localement (défaut : `Main`). |
| `--no-main` | Génère une bibliothèque sans `MainRun.java` ; autorise une entrée vide. |
| `--spago` | Compile le projet Spago directement via le frontend embarqué `mu`. |
| `--spago-test` | Inclut `test/**/*.purs` lors d'une compilation Spago via `mu`. |
| `--spago-package NAME` | Sélectionne un package du workspace dans `spago.lock`. |
| `--sources GLOB` | Compile des fichiers/globs `.purs` explicites via `mu` (répétable). |
| `--from-corefn` | Lit des fichiers TAST `corefn.json` pré-générés depuis `--input` au lieu d'invoquer `mu`. |
| `--emit-tcorefn` | Écrit aussi les fichiers `corefn.json` sur disque lors d'une compilation via `mu`. |
| `--force` | Ignore `.mu-cache` et recompile tous les modules. |
| `--strict` | Échoue en présence d'avertissements non filtrés. |
| `--censor-codes CSV` | Codes d'avertissements séparés par des virgules à masquer (répétable). |
| `--json-errors` | Émet les diagnostics en JSON compatible `purs`. |
| `--records=maps` | Utilise des records `Map` au lieu des classes de records typés. |
| `--loop-invariants=off` | Désactive le cache d'invariants de boucle. |
| `--direct-calls=off` | Désactive les appels statiques directs. |
| `--int-functions=off` | Désactive les fonctions spécialisées `Int`. |
| `--ownership=off` | Désactive les workers consommateurs. |
| `--no-chunk` | Désactive le découpage en helpers `__chunk$N`. |

`--input` configure l'entrée TAST (`output` par défaut) et `--java-output` la
destination (`<input>/java` par défaut), relativement au dossier appelant. Le
backend crée la destination et ses parents. `--output` est un **alias d'entrée** :
Spago 1.0.3 passe les `backend.args`, puis ajoute `--output` et le chemin TAST
absolu lorsque son option de sortie est renseignée. Aucun argument positionnel
`build` n'est transmis. La paire d'alias `--input`/`--output` compte comme une seule
option ; le parseur générique et les options FFI de PBO ne sont pas utilisés ici.
La destination Java implicite est dérivée après parsing de tous les arguments ;
un `--java-output` explicite reste prioritaire quel que soit leur ordre.

Seul le sous-arbre réservé `<input>/java/` peut être imbriqué dans les TAST.
Les autres chevauchements sont rejetés, y compris à travers les ancêtres symlinks :
un lien `java -> Main` ne permet pas d'écrire dans un dossier de module. Après chargement,
`Driver.validateMain` exige un module présent, avec un `main` exporté défini
localement (binding PureScript ou foreign). Un simple réexport est refusé. Ces
contrôles précèdent la création du dossier de sortie ; l'ABI de `main` reste
celle du runtime décrit ci-dessous.

### 2. Chargement TAST (`mu` embarqué ou `--from-corefn`) et optimisation PBO

Par défaut, lorsqu'un `spago.yaml` est présent (et qu'aucun TAST pré-généré
n'est ciblé par `--from-corefn`), [Frontend.Compile](../src/Javapurs/Frontend/Compile.purs)
découvre les sources via [Frontend.SpagoSources](../src/Javapurs/Frontend/SpagoSources.purs),
compile les `.purs` en mémoire avec `mu` (cache incrémental dans `output/.mu-cache`)
et convertit directement l'IR typé vers PBO via [Frontend.MuBridge](../src/Javapurs/Frontend/MuBridge.purs).
Les fichiers `corefn.json` non-TAST écrits par `purs ide` sont ignorés
automatiquement.

En mode `--from-corefn` (ou sur une sortie TAST pré-générée sans workspace),
[Input.readModules](../src/Javapurs/Input.purs) est la frontière stricte de
Javapurs. Le vocabulaire TAST/`tcorefn` désigne le format enrichi (`mu` ou fork
PureScript) ; le chemin consommé reste `output/<Module>/corefn.json` :

1. Lecture des entrées immédiates du dossier ; les fichiers à la racine, notamment
   `cache-db.json`, ne sont pas des modules. Le sous-arbre `java/` en minuscules
   est réservé aux sources Java, au manifeste, au staging et aux classes ; il
   est exclu avant toute lecture de module. Chaque autre sous-dossier exige un
   `corefn.json` régulier et lisible. Les symlinks de dossiers/fichiers sont suivis ;
   les liens cassés échouent. Exception : le frontend produit des dossiers `Prim`
   et `Prim.*` avec seulement `docs.json`. L'absence de CoreFn y est normale ; un
   CoreFn présent dans ces dossiers est tout de même contrôlé.
2. Un seul parsing JSON, puis présence obligatoire des tableaux `dataDecls`,
   `classDecls` et `typeTable`. Ils peuvent être vides. Leur absence ou une valeur
   non-tableau nomme le champ et demande le fork TAST avec une reconstruction
   dans un output neuf. Le décodage structurel reste celui de PBO, y compris sa
   validation des annotations d'usage.
3. Index par nom de module décodé : tout doublon nomme les deux fichiers. Chaque
   import hors `Prim`/`Prim.*` doit avoir un module chargé ; sinon le diagnostic
   identifie la dépendance, l'importeur et son fichier. Le tri PBO par dépendances
   s'applique ensuite, avec le même ordre d'entrée.

Le [réglage de lecture](../src/Javapurs/Input.js) conserve `GOPURS_JOBS` : chaîne
décimale de 1 à 64, repli à 1 sinon. Les lectures parallèles se font par lots
bornés en conservant l'ordre des résultats. Une erreur de lecture, parsing,
décodage ou graphe est fatale, même pour un module inutilisé par `main` ou avec
`--no-main`. Elle précède `Output.withOutput`, donc la préparation/publication
Java et l'optimisation. La génération précédente, son manifeste et les caches
PBO restent intacts ; une nouvelle destination n'est pas créée.

Dans le fork Haskell, [Make](../../../purescript/src/Language/PureScript/Make.hs)
enchaîne typage, conversion CoreFn, optimisation et renommage.
[CoreFn.Desugar.moduleToCoreFn](../../../purescript/src/Language/PureScript/CoreFn/Desugar.hs)
réalise la conversion ; [CoreFn.ToJSON.moduleToJSON](../../../purescript/src/Language/PureScript/CoreFn/ToJSON.hs)
sérialise notamment `dataDecls`, `classDecls` et `typeTable`.
[Make.Actions](../../../purescript/src/Language/PureScript/Make/Actions.hs) écrit
le JSON pour la cible CoreFn. Côté PBO,
[CoreFn.Json.decodeModule](../../../purescript-backend-optimizer-javapurs/src/PureScript/Backend/Optimizer/CoreFn/Json.purs)
est le décodeur consommé par `Input`, et
[CoreFn.Sort.sortModules](../../../purescript-backend-optimizer-javapurs/src/PureScript/Backend/Optimizer/CoreFn/Sort.purs)
ordonne les modules. Le lecteur générique `App.coreFnModulesFromOutput`, plus
tolérant envers les fichiers absents ou invalides, n'est plus appelé par Javapurs.

Les types d'expression, `dataDecls`, `classDecls` et la table de types appartiennent
à cette frontière. Après décodage et optimisation, le backend travaille sur les
types PBO et leurs nœuds `Typed`/`TypeApp`, pas sur le JSON brut. Un argument de
`TypeApp` n'est pas à lui seul le type du résultat : le guide
[Types, représentations et conventions d'appel](representations.md) relie les
producteurs de preuves, leur propagation et les types Java effectivement émis.
La présence des trois tableaux est un contrat d'entrée minimal, pas un numéro de
schéma ni une preuve que toutes les annotations de types sont complètes. Les
replis du décodeur PBO et les barrières de preuve des passes gardent leur rôle.

`Driver.compile` rend visibles le chargement/tri, la préparation des directives
et helpers communs, puis l'optimisation/émission vers le staging. `Output` ajoute
la phase finale de publication. Le pilote appelle le
builder séquentiel `buildModules`, avec les sémantiques étrangères communes et
la limite de réécriture configurée, 10 000 par défaut. Il fournit les hooks de
préparation, cache et émission.
Le hook `onSkipModule` renvoie actuellement `Nothing` : la présence de `.purmeta`
ne constitue pas un cache des fichiers Java émis par Javapurs.

Points d'entrée PBO : [App](../../../purescript-backend-optimizer-javapurs/src/PureScript/Backend/Optimizer/App.purs),
[Builder](../../../purescript-backend-optimizer-javapurs/src/PureScript/Backend/Optimizer/Builder.purs),
[CoreFn](../../../purescript-backend-optimizer-javapurs/src/PureScript/Backend/Optimizer/CoreFn.purs).

### 3. Traduction d'un module

Le hook `onCodegenModule` appelle `Driver.compileModule`. Celui-ci lit le fragment
Java par [Ffi.loadForeign](../src/Javapurs/Ffi.purs), décrit cette sélection et les
bindings déclarés/conservés avec `Ffi.describeForeign`, puis abaisse le module via
[Pipeline.lowerModule](../src/Javapurs/Pipeline.purs). Ce pipeline pur transforme
un `BackendModule` en `JavaFile` : traduction, renommage, puis chunking optionnel.
Sa première étape, `CodeGen.translateWithIntFunctions`, coordonne dans l'ordre :

1. `Ownership.prepare`, si activé : sélection des fonctions consommatrices,
   réécriture du module, déclarations de workers et classes rendues mutables.
2. Analyse TCO des bindings, puis `RecordTypes.annotateRecordTypes`.
3. `FunctionTypes.annotateFunctionTypes`, si les fonctions Int sont activées.
4. Traduction des expressions, fonctions, bindings récursifs et branches dans
   `CodeGen.Expr`. `translateLoop` prépare les invariants et les paramètres Int lorsque les
   conditions de contrôle le permettent.
5. Déclarations des classes d'ADT depuis `dataDecls`, collecte des formes de
   records et assemblage d'un `JavaFile`.
6. `DirectCalls.directCalls`, si activé, puis `Reuse.reuseConstructors`.

Le résultat contient `decls` et `recordShapes`. Les entrées simplifiées comme
`translate` ou `translateWithRecords` donnent des valeurs par défaut aux
options supplémentaires. Elles ne réalisent pas les étapes suivantes de `Pipeline`.

[Traduction des expressions](expressions.md) détaille le dispatcher, les contextes
de position/effet, les captures des closures, les priorités des appels et le
contrat `Translation` : statements ordonnés puis résultat dans leur portée.

Le guide des [passes spécialisées](specialized-passes.md) expose sélection,
admission, transformation et repli pour appels directs, boucles, invariants,
réutilisation et ownership. Il relie chaque preuve aux contre-exemples testés.

### 4. Noms lexicaux puis découpage

`Pipeline.lowerModule` applique `Rename.renameExpr` aux déclarations, puis `Chunk.chunkFile`,
sauf avec `--no-chunk`. **Cet ordre est un contrat de la passe.**

- `Rename` distingue les bindings homonymes par des suffixes `$rN` et restaure
  les environnements à la sortie des blocs, lambdas et branches. Les valeurs
  et les cibles de boucle ont des environnements distincts.
- `Chunk` décide quelles valeurs peuvent devenir des méthodes `__chunk$N`.
  `Chunk.Captures` décrit dépendances et barrières ; `Chunk.Extraction` décide
  de l'admission. Les variables libres deviennent des paramètres avec leur type
  Java effectif.
- L'appel produit conserve les dépendances de ses arguments : une extraction
  englobante doit encore transporter ces captures.
- Les mutations de locaux extérieurs, sauts de boucle et fragments Java opaques
  imposent des restrictions d'extraction. Les initialiseurs récursifs gardent
  leurs accès aux cellules du scope récursif.

Le budget courant est 256 unités ; les scopes de blocs/lets sont pondérés par
`4 * min (257, coût)`, et les helpers sont limités à 64 paramètres. Ce coût guide
le découpage du travail de `javac` et de la taille des méthodes ; il ne mesure
pas exactement les octets de bytecode. `BigFunction` a montré qu'un budget
additif seul laissait des `Supplier` profondément imbriqués très coûteux à
attribuer. Voir le [guide du chunker](chunking.md) et ses
[régressions ciblées](testing.md#chunker-et-bigfunction).

Les contrats de chaque famille de nœuds, les binders et les parcours communs
sont détaillés dans [AST Java, parcours et portées](ast.md).

### 5. Rendu, FFI et écritures

[Emit.emitModule](../src/Javapurs/Emit.purs) appelle `Printer.printExpr` pour les
déclarations du fichier découpé et `RecordPrinter` pour les classes de records.
Il assemble la classe avec les membres étrangers produits par `Ffi.renderForeign`.
Son helper `writeJava` annote les erreurs avec le nom Java, puis délègue à
[Output](../src/Javapurs/Output.purs), propriétaire du staging et de la publication.

Le [guide du rendu Java](printing.md) détaille le dispatcher, le plan des corps
dans `Printer.Body`, les déclarations, les frontières `Supplier` et l'échappement
commun de `Printer.Syntax`. Les renderers de records utilisent les mêmes
constructions de chaînes et d'enveloppes.

| Fichier généré | Responsabilité actuelle |
| --- | --- |
| `__M$App_Main.java` pour `App.Main` | Nom dans `Naming.modulePrefix`, membres étrangers dans `Ffi`, assemblage et staging dans `Emit.emitModule`. |
| `__Record$….java` | Nom structurel dans `RecordShapes`, corps dans `RecordPrinter`, staging dans `Emit.emitModule`. |
| `__IntFn.java` | `Runtime.intFunctionSource`, préparé une fois par `Emit.emitRuntime`. |
| `TcoLoop.java` | `Runtime.tcoLoopSource`, préparé une fois par `Emit.emitRuntime` si au moins un module est chargé. |
| `MainRun.java` | `Runtime.mainRunSource`, préparé par `Emit.emitModule` pour le module sélectionné par `--main`. |
| `.javapurs-manifest.json` | Inventaire version 1 et SHA-256 des fichiers Java, avec relevé `ffi` version 1 ; publié par `Output` après les sources. |

[Runtime](../src/Javapurs/Runtime.purs) possède les trois templates communs et les
cinq implémentations globales intégrées de `builtinGlobalSource`, sans I/O.
`IntFunctions.runtimeSource` reste un alias vers le
template `__IntFn`, utilisé par les fixtures et benchmarks existants. Une entrée
vide est admise avec `--no-main` et produit seulement `__IntFn.java` et le manifeste.

Les classes utilisent le package Java par défaut. `__M$Main` représente le module
PureScript `Main` ; `MainRun` est l'entrée JVM. Les constructeurs sont des classes
imbriquées, par exemple `__M$Data_Maybe.Just`. Les noms de fichiers contenant `$`
doivent être entourés de quotes simples lorsqu'ils apparaissent littéralement
dans une commande shell, par exemple `'__M$Main.java'`.

`--main` sélectionne le launcher parmi les modules chargés. Le pilote ne filtre
pas les modules chargés par atteignabilité depuis ce point d'entrée. Les sorties
inventoriées de modules supprimés/renommés sont retirées lors de la publication.
Une sélection invalide échoue en conservant la génération précédente ; un succès
`--no-main` retire son ancien launcher inventorié.

### Cycle de vie des sorties Java

[Output.purs](../src/Javapurs/Output.purs) encadre l'action du pilote avec `bracket` :
acquisition, émission, publication mesurée, libération. Son
[FFI Node](../src/Javapurs/Output.js) possède les opérations filesystem :

1. Création de la destination et acquisition exclusive de `.javapurs-work/` par
   `mkdir`. `owner.json` enregistre le PID ; un propriétaire vivant produit
   `Java output is busy`. Lecture du manifeste de la génération précédente.
2. Émission sous `stage/`. L'inventaire accepte les noms Java simples ; deux
   productions de même nom sont permises seulement si leurs octets coïncident.
   Un échec à cette étape conserve les sources publiées.
3. Avant publication, contrôle de tous les fichiers concernés et du manifeste.
   Chaque fichier géré doit encore correspondre à son SHA-256 enregistré. Un
   fichier étranger portant un nom émis est adopté seulement s'il est identique.
   Répertoires, symlinks, fichiers modifiés et collisions sont préservés avec
   diagnostic. Les fichiers gérés devenus inutiles sont inclus dans les retraits.
4. Sauvegarde des fichiers remplacés/retirés sous `backup/`, puis écriture atomique
   du journal `publishing`. Retrait de l'ancien `MainRun.java`, publication des
   modules/helpers, puis du nouveau launcher, même si celui-ci est identique.
   Le manifeste conserve `version: 1`, l'inventaire `files` (`Nom.java` → SHA-256)
   et le relevé `ffi` (`version: 1`, `modules`). Il est écrit ensuite, puis le
   journal passe à `committed` et le dossier de travail est retiré. Le rapport FFI
   appartient ainsi à la même génération que les fichiers et suit leur retour arrière.
5. Sur erreur de publication, restauration de la génération et du manifeste
   précédents. La restauration valide d'abord toutes les empreintes et sauvegardes,
   puis restaure le launcher après ses modules. Un conflit externe ou une erreur
   de restauration conserve le journal pour une reprise explicite.

À la prochaine acquisition, si le PID précédent est mort, un journal `publishing`
entraîne cette restauration ; `committed` conserve les nouveaux fichiers ; sans
journal, seul le staging est abandonné. Un message signale la récupération. Des
métadonnées de reprise incomplètes/invalides arrêtent l'opération sans supprimer
ce dossier. Pour diagnostiquer une reprise refusée, conserver `.javapurs-work`,
examiner le chemin signalé, son entrée dans `journal.json` et sa sauvegarde avant
de rétablir les octets attendus ou de choisir une destination neuve.

La publication est journalisée **fichier par fichier**. Le succès du processus
signale la fin de la génération ; `.javapurs-work` indique une opération active
ou une récupération à terminer. Les tests couvrent erreurs filesystem et mort
du processus ; il n'y a pas de protocole `fsync` garantissant la durabilité après
une coupure machine.
L'inventaire concerne les sources Java, tandis que les caches PBO `.purmeta` et
les classes produites par `javac` ont leur propre cycle de vie.

**Migration des sorties anciennes :** sans manifeste, seuls les fichiers
identiques à la génération courante sont adoptés. Les autres fichiers étrangers
restent en place ; un ancien launcher non inventorié fait échouer `--no-main`
pour rendre explicite le conflit. Utiliser une destination neuve via
`--java-output`, ou archiver les anciennes sources générées identifiées avant
de les régénérer, permet d'établir le premier inventaire.

### 6. Compilation et exécution Java

L'appelant lance `javac`, fournit les JAR éventuels et choisit la cible de
bytecode. `MainRun` lit le champ `main` du module et exécute un `Supplier` par
`get()` ou une `Function` par `apply(null)`. L'appel est unique et le `Supplier`
est prioritaire si l'objet implémente les deux interfaces. La valeur retournée
est ignorée. Une autre valeur, y compris `null`, lève `IllegalStateException`
avec le champ Java et la classe effective, au lieu d'un retour réussi sans action.
Le diagnostic utilise `getClass().getName()`, sans appeler `toString()` sur la
valeur étrangère. Les exceptions d'initialisation et d'exécution gardent leur
propagation JVM ordinaire ; les stubs FFI restent appelés via leur ABI.

Le contrôle d'existence/export de `Driver` a lieu à la génération ; celui de la
valeur effective a lieu sur la JVM, après initialisation du module. La
[suite d'entrée JVM](testing.md#entrée-jvm-et-jar) vérifie codes et diagnostics
en classes et JAR. Les effets asynchrones doivent eux-mêmes organiser leur
attente, selon le [contrat de durée de vie](ffi-runtime.md#supervision-parallèle-et-processus).

Les commandes minimales et le classpath sont dans le
[README](../README.md#quick-start). Pour b8x, les scripts
[build](../../../b8x/bin/build) et [_javapurs](../../../b8x/bin/_javapurs)
emploient les records Maps, `javac --release 17` et les JAR de
`run/bak/java/lib/`. Ce sont des choix d'intégration applicative.
Le lien `output` pointe vers `run/bak/java/output` ; les sources sont dans
`output/java/`, les classes dans `output/java/classes/`. Le backend est invoqué
une fois en `--no-main`, puis [_java-launchers.mjs](../../../b8x/bin/_java-launchers.mjs)
réutilise `Runtime.mainRunSource` pour chaque module `Main`/`*.Main` exportant
`main`. Ces launchers résident dans `output/java/launchers/` ; `bin/run` utilise
les classes depuis le même layout, localement et dans Docker. Le nettoyage du
dossier `output` retire donc ensemble TAST, Java, manifeste, launchers et classes.

### Diagnostics et durées

[Metrics.measure](../src/Javapurs/Metrics.purs) conserve les libellés `load TAST + sort`,
`prepare`, `optimize + emit`, `publish Java` et `backend total`. Les phases sont incluses dans
le total, et un échec est marqué `(failed)` avant propagation.
Depuis M03, l'écriture unique de `TcoLoop` appartient à `prepare`.

[Diagnostics.withContext](../src/Javapurs/Diagnostics.purs) ajoute le contexte aux
erreurs remontées par le chargement, la lecture FFI et les écritures. Exemples :
`load TAST from output: ENOENT…`,
`load TAST from output: read TAST output/Unused/corefn.json: Incompatible TAST: typeTable must be an array…`,
`compile module Missing: read Java FFI src/Missing.java: EISDIR…` ou
`publish Java to output/java: Java output conflict; preserving …`.
La frontière `Main` produit un code de sortie 1 pour ces erreurs.
Un échec de chargement marque `load TAST + sort` et `backend total` comme échoués,
sans atteindre les phases de préparation ou de publication.

## Où se trouve une responsabilité ?

| Question | Sources à lire |
| --- | --- |
| Où sont définies les options et les valeurs par défaut ? | [Main](../src/Main.purs), [Config](../src/Javapurs/Config.purs). |
| Comment sont pilotées les phases et les durées ? | [Driver](../src/Javapurs/Driver.purs), [Metrics](../src/Javapurs/Metrics.purs), [Diagnostics](../src/Javapurs/Diagnostics.purs). |
| Qui exige le TAST enrichi et un graphe complet avant émission ? | [Input](../src/Javapurs/Input.purs), [lecture bornée](../src/Javapurs/Input.js), décodeur et tri PBO. |
| Quel est l'ordre des passes Java après PBO ? | [Pipeline](../src/Javapurs/Pipeline.purs). |
| Qui lit les fragments FFI et assemble les fichiers Java ? | [Ffi](../src/Javapurs/Ffi.purs), [Emit](../src/Javapurs/Emit.purs). |
| Qui possède inventaire, publication et récupération ? | [Output](../src/Javapurs/Output.purs), [FFI filesystem](../src/Javapurs/Output.js). |
| Où sont les templates communs et le launcher JVM ? | [Runtime](../src/Javapurs/Runtime.purs). |
| Comment sont nommés modules, constructeurs et locaux ? | [Naming](../src/Javapurs/Naming.purs), [Rename](../src/Javapurs/Rename.purs). |
| Quels nœuds Java existent et quels sont leurs enfants/portées ? | [JavaAst](../src/Javapurs/JavaAst.purs), [contrats de l'IR](ast.md). |
| Où sont analysés les sauts et leurs frontières ? | [ControlFlow](../src/Javapurs/ControlFlow.purs). |
| Quel texte brut peut être renommé ou considéré sans captures ? | [Raw](../src/Javapurs/Raw.purs). |
| Comment sont traduits applications, effets, bindings et branches ? | [CodeGen](../src/Javapurs/CodeGen.purs), [Expr](../src/Javapurs/CodeGen/Expr.purs), [Context](../src/Javapurs/CodeGen/Context.purs), [Syntax](../src/Javapurs/CodeGen/Syntax.purs), [guide des expressions](expressions.md). |
| Quelle preuve de type peut être projetée ou propagée ? | [TypeEvidence](../src/Javapurs/TypeEvidence.purs), [FunctionTypes](../src/Javapurs/FunctionTypes.purs), [RecordTypes](../src/Javapurs/RecordTypes.purs). |
| Quand un paramètre ou une fonction devient-il primitif ? | [Representation](../src/Javapurs/Representation.purs), [IntLoops](../src/Javapurs/IntLoops.purs), [IntFunctions](../src/Javapurs/IntFunctions.purs), [guide des représentations](representations.md). |
| Quels calculs peuvent être mis en cache dans une boucle ? | [PureInvariants](../src/Javapurs/PureInvariants.purs), [LoopInvariants](../src/Javapurs/LoopInvariants.purs). |
| Quand utilise-t-on un worker statique ou un constructeur existant ? | [DirectCalls](../src/Javapurs/DirectCalls.purs), [Reuse](../src/Javapurs/Reuse.purs). |
| Quelle preuve autorise la consommation d'un arbre ? | [Ownership](../src/Javapurs/Ownership.purs), [Candidates](../src/Javapurs/Ownership/Candidates.purs), [Analysis](../src/Javapurs/Ownership/Analysis.purs), [guide des passes](specialized-passes.md). |
| Qui gère snapshots, cellules et émission des workers consommateurs ? | [Model](../src/Javapurs/Ownership/Model.purs), [Cells](../src/Javapurs/Ownership/Cells.purs), [Workers](../src/Javapurs/Ownership/Workers.purs). |
| Quels records peuvent avoir une classe spécialisée ? | [RecordTypes](../src/Javapurs/RecordTypes.purs), [RecordShapes](../src/Javapurs/RecordShapes.purs). |
| Pourquoi une expression est-elle extraite dans un helper ? | [Chunk](../src/Javapurs/Chunk.purs), [Captures](../src/Javapurs/Chunk/Captures.purs), [Extraction](../src/Javapurs/Chunk/Extraction.purs), [guide du chunker](chunking.md). |
| Comment sont rendus blocs, boucles, classes et records ? | [Printer](../src/Javapurs/Printer.purs), [Body](../src/Javapurs/Printer/Body.purs), [Declarations](../src/Javapurs/Printer/Declarations.purs), [RecordPrinter](../src/Javapurs/RecordPrinter.purs), [guide du rendu](printing.md). |
| Où sont les chaînes Java et les enveloppes Supplier communes ? | [Printer.Syntax](../src/Javapurs/Printer/Syntax.purs). |
| Où sont fixées les représentations des littéraux Char/Number ? | [Literals](../src/Javapurs/Literals.purs), partagé par la traduction ordinaire et ownership. |
| Qui possède annulation, callbacks, références et promesses ? | [Contrats FFI et runtimes](ffi-runtime.md), fragments Java des ports et pont PureScript Promise/Aff. |

`JavaExpr` représente valeurs, statements, déclarations et sélecteurs de méthodes.
`traverseChildren` définit leurs enfants ; `children`, `mapChildren` et
`rewriteBottomUp` en dérivent. `DirectCalls` et `Reuse` utilisent ces parcours,
`Rename` leur ajoute les règles lexicales. Les analyses de contrôle appartiennent
à `ControlFlow`, consommé par `CodeGen` et `Printer`. `Ownership.Workers` utilise
le rendu de `Printer` pour son budget de découpage des branches, une heuristique
en caractères distincte du coût du chunker Java.

## Représentations et invariants à conserver

Le [contrat des représentations](representations.md) détaille les frontières
`Typed`/`TypeApp`, les conversions, les signatures de constructeurs et les
obligations des callbacks et Maps FFI.

- **Fonctions.** L'ABI publique curryfiée utilise `Function<Object, Object>`.
  `JavaTypedAbs` peut porter une preuve Int tout en gardant un argument Java
  `Object`. `JavaIntAbs` utilise `__IntFn`, qui implémente aussi `IntUnaryOperator`.
  Une signature de worker peut, elle, déclarer un paramètre `int`.
- **Initialisation.** `JavaAssign` délègue à `__init$…`. `JavaLazyAssign` possède
  un état et un getter d'initialisation. `DirectCalls` respecte l'ordre des
  déclarations et distingue bindings eager, lazy et appels récursifs saturés.
  Un appel depuis un binding lazy peut survenir avant l'affectation d'un champ
  eager situé plus haut dans le fichier : ce chemin garde le contrôle du champ.
- **Effets.** Un effet différé est construit avant d'être forcé. Extraire son
  corps ou ses captures doit conserver le moment, l'ordre et le nombre d'exécutions.
- **Boucles.** Une cible `JavaContinue` identifie sa boucle. Le printer peut
  émettre un `continue` direct ou passer par `TcoLoop` lorsqu'une frontière de
  méthode l'impose. Les closures conservent les snapshots de leur itération.
- **ADT.** Les champs sont génériques ou primitifs suivant la preuve de type.
  Les constructeurs nullaires ont des holders dédiés. Les classes admises par
  l'analyse d'ownership peuvent avoir des champs mutables pour les workers.
- **Records.** Les formes closes éligibles utilisent des classes immuables
  compatibles avec `Map`; les autres formes gardent le chemin Map. Une annotation
  `TypeApp` ou une queue polymorphe ne prouve pas une forme close.
- **Java brut.** `JavaRaw` est opaque ; `Raw` définit les formes fermées admises
  et le scanner de renommage de compatibilité. Les lectures/écritures/binders
  produits par le compilateur sont structurels, notamment la division/modulo Int.
  Voir le [contrat du texte brut](ast.md#java-brut).

## Runtime et FFI des ports

Le [guide FFI/runtime](ffi-runtime.md) détaille enveloppes curryfiées/Effect,
propriétaires des états, transitions de fibres, synchronisation, durée de vie
des callbacks, conversions d'erreurs et dépendances externes.

### Résolution et forme des fragments

`Ffi.loadForeign` appelle `findFfiFile ".java" [] Nothing moduleName modulePath` dans PBO.
Le [résolveur](../../../purescript-backend-optimizer-javapurs/src/PureScript/Backend/Optimizer/FfiSupport.js)
essaie le fichier adjacent au `.purs`, puis les racines découvertes dans `.spago`,
`spago.d` et le dossier appelant. Il cherche les variantes de chemin du module
sous `src/` ou à la racine. Le pilote Java ne lui transmet pas de dossier FFI CLI.

`loadForeign` retourne un `Maybe ForeignSource`, contenant le chemin et le texte
lus. Un fragment fournit les membres de la classe générée : champs exportés et
méthodes privées éventuelles, avec noms de types Java qualifiés. `renderForeign`
insère un fragment non vide tel quel, sinon produit des stubs pour les imports
étrangers. Chaque stub de binding est `Function` et `Supplier` et identifie
`Module.binding` à l'appel/forçage, comme sa méthode varargs. Le champ commun
historique `FFI_STUB` est toujours présent. Une erreur de lecture
du fichier sélectionné est propagée avec son chemin. `javac` contrôle ensuite
les références Java ; le backend n'adapte pas automatiquement une signature
Java ordinaire à l'ABI curryfiée.

`describeForeign` enregistre les chemins absolus/réels, leur origine, le fragment
retenu et son SHA-256, les bindings et leur présence dans l'inventaire optimisé.
Le champ `ffi` du manifeste distingue fourni/vide/absent et garde
`verification: "not-checked"`. Le [schéma du relevé](ffi-runtime.md#relevé-de-la-génération)
précise cette frontière et la correction d'une dépendance locale/registre mal
sélectionnée ; la [table de couverture](ffi-runtime.md#couverture-exécutée-et-dépendances-des-quatre-ports)
relie les assertions aux fixtures et dépendances transitives.

La présence d'une FFI JavaScript dans un port est compatible avec la présence
d'une FFI Java : elles servent les chemins de compilation et d'exécution respectifs.

### Implémentations à consulter

| Contrat | Emplacement et représentation |
| --- | --- |
| `Effect a` | [Effect.java](../../javapurs-effect/src/Effect.java) : fonctions curryfiées et actions `Supplier`. Certaines primitives ont aussi un rendu intégré au compilateur. |
| Console | [Console.java](../../javapurs-console/src/Effect/Console.java) : bindings Java du port. |
| `Ref a` | [Ref.java](../../javapurs-refs/src/Effect/Ref.java) : cellule `Object[]` d'un élément ; lecture, écriture et modification sont synchronisées sur la cellule. |
| `Aff a` | [Aff.java](../../javapurs-aff/src/Effect/Aff.java) : interpréteur bind/map, annulation à cause unique, inscriptions retirables, fibres daemon, bracket masqué, supervision du sous-arbre et coordination parallèle. |
| `Promise a` | [Promise/Internal.java](../../javapurs-js-promise/src/Promise/Internal.java) : états pending/réglé, adoption et abonnements ; réactions eager trampolinées hors verrous, sans microtasks JS. |
| Pont Promise/Aff | [Promise/Aff.purs](../../javapurs-js-promise-aff/src/Promise/Aff.purs) : pont PureScript vers les deux runtimes précédents. |

Pour une FFI `Effect (Promise a)`, l'effet retourne un objet `PromiseValue` du
module généré `__M$Promise_Internal`. Un Aff suit les opérations de son port et
ne se réduit pas à un `Supplier` arbitraire. Les callbacks, erreurs et annulations
doivent respecter les enveloppes prévues par ces runtimes.

La JVM n'attend pas spontanément les fibres daemon. Les
[suites FFI ciblées](testing.md#runtimes-ffi-et-interopérabilité) attendent la
complétion, propagent les erreurs au processus et exercent le pont réel en
records typés et Maps. Elles couvrent aussi la sélection transitive du port
`javapurs-foreign`, nécessaire à la conversion des rejets.

La couverture Java se vérifie par port et par application. Les JAR et les FFI
applicatives appartiennent à l'application ; le nom d'un dépôt ou la seule
compilation d'une classe ne décrit pas sa couverture fonctionnelle.

## Préparer une modification

1. Identifier la responsabilité et le niveau d'entrée : TAST/PBO, `JavaAst`,
   printer, FFI ou pilote.
2. Lire le contrat et les consommateurs du résultat, notamment lorsque les
   types Java ou les portées changent de représentation.
3. Choisir les lignes pertinentes de la [matrice de tests](testing.md#matrice-des-tests).
4. Pour un refactoring de génération, conserver les mêmes entrées, options,
   versions et FFI lors de la comparaison des sources Java.
5. Mettre à jour le contrat et consigner les preuves ciblées dans le registre.

Le [plan de travail actif](../todo.md) donne les lots et leurs critères de
fin. Les [preuves M01–M11](testing.md#validation-m11) clôturent le plan v1 de
maintenabilité. La matrice décrit les vérifications par responsabilité ; elle sert à
sélectionner les contrôles adaptés à chaque changement.
