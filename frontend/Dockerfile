FROM node:22.23.5-alpine3.24 AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

# nginx sem root: roda como usuário "nginx" (uid 101) e escuta 8080 dentro do container.
FROM nginxinc/nginx-unprivileged:1.30.6-alpine3.24 AS runner
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
# Configuração comum aos dois server (fora de conf.d para não ser carregada sozinha).
# É um template: ao iniciar, o entrypoint da imagem troca ${API_UPSTREAM} e o DNS local e grava
# /etc/nginx/gastrotag/site.conf. O filtro limita a troca às variáveis listadas.
ENV API_UPSTREAM=api:3333
# Proxy HTTPS na frente (ver nginx-realip.conf). O padrão não confia em ninguém.
ENV TRUSTED_PROXY_CIDR=127.0.0.1/32
ENV REAL_IP_HEADER=X-Real-IP
ENV NGINX_ENVSUBST_OUTPUT_DIR=/etc/nginx/gastrotag
ENV NGINX_ENVSUBST_FILTER=API_UPSTREAM|NGINX_LOCAL_RESOLVERS|TRUSTED_PROXY_CIDR|REAL_IP_HEADER
# Faz o entrypoint exportar NGINX_LOCAL_RESOLVERS a partir do /etc/resolv.conf.
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
COPY nginx-site.conf /etc/nginx/templates/site.conf.template
COPY nginx-realip.conf /etc/nginx/templates/realip.conf.template
USER root
RUN mkdir -p /etc/nginx/gastrotag && chown 101:101 /etc/nginx/gastrotag
USER 101
EXPOSE 8080 8081
CMD ["nginx", "-g", "daemon off;"]
