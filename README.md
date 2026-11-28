# Escala São Tarcísio

Sistema para montar a escala de coroinhas e acólitos de uma paróquia, no celular e no computador. Avisa na hora sobre restrições, datas bloqueadas, duplas que não podem servir juntas, nomes repetidos e naveteiro sem preparo. Gera a imagem do mês para enviar aos pais.

HTML, CSS e JavaScript sem etapa de build, hospedados no GitHub Pages, com banco e login no Supabase.

**Nenhum dado real fica neste repositório.** Os dados das crianças ficam só no banco, protegidos por login e por RLS. Os arquivos em `tests/fixtures` têm nomes inventados.

## Rodar na máquina

```bash
npm test
python -m http.server 5173 --bind 127.0.0.1
```

Com `js/config.js` vazio, o sistema abre em modo de teste em `localhost`, guardando os dados só no navegador. Publicado sem configuração, ele não abre.

## Colocar no ar

1. No Supabase, crie um projeto e rode `supabase/migrations/0001_escala.sql` no SQL Editor.
2. Em **Authentication > Users**, crie o usuário com **Add user**. Marque o e-mail como confirmado.
3. Dê acesso a esse usuário no SQL Editor:
   ```sql
   insert into public.editores (user_id)
   select id from auth.users where email = 'email-do-usuario';
   ```
4. Em **Authentication > Sign In / Providers**, desligue **Allow new users to sign up**.
5. Em **Authentication > URL Configuration**, coloque o endereço do GitHub Pages em **Site URL** e em **Redirect URLs**. É o que faz o link de "Esqueci a senha" funcionar.
6. Em `js/config.js`, coloque a URL do projeto e a chave publicável. Nunca use a chave secreta.
7. Publique o repositório e ligue o GitHub Pages em **Settings > Pages**, a partir da branch `main`, pasta raiz.
8. Entre no sistema e use **Ajustes > Trazer dados** com o arquivo baixado do sistema antigo.

## Se o sistema parar de abrir

O plano gratuito do Supabase pausa projetos parados. A rotina `.github/workflows/manter-ativo.yml` evita isso consultando o banco a cada 4 horas. Se mesmo assim ele pausar, o Supabase manda antes um e-mail "is going to be paused" e depois outro "has been paused"; reative o projeto no painel do Supabase (botão Resume).

## Manutenção

- `js/regras.js`: regras de escala e importação, cobertas por `tests/regras.test.mjs`.
- `js/dados.js`: acesso ao banco e o modo de teste local.
- `js/app.js`: telas e eventos.
- `vendor/` e `fonts/`: bibliotecas e fontes com versão fixa, servidas pelo próprio site.
