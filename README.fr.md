# Parler pour Magpie

Dictée basée sur [Synapsr/Parler](https://github.com/Synapsr/Parler). Choisissez **Magpie**, saisissez l’adresse de la passerelle se terminant par /v1 et sa clé. Le modèle par défaut est **warp-voice/wispr**. Les modèles locaux et les autres services compatibles OpenAI restent disponibles.

L’option **Transcrire pendant la dictée** envoie le son par segments avant la fin de l’enregistrement. Chaque segment compte pour une requête. Annuler arrête les envois suivants. En cas d’échec, la dictée reste sur cet ordinateur pour un nouvel essai.

Voir les [instructions de compilation](docs/contributing.md). Recherchez les mises à jour signées de ce dépôt dans **Réglages → À propos**.

## Remerciements

Parler s'appuie sur [Handy](https://github.com/cjpais/Handy), l'app de dictée open source de CJ Pais : la capture du micro vient de sa bibliothèque [`handy-recorder`](https://crates.io/crates/handy-recorder), et la pastille qui ne vole pas le focus ainsi que le collage adapté à la disposition du clavier en sont adaptés. Voir [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Licence

[MIT](LICENSE) © Synapsr
