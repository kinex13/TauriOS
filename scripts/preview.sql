INSERT INTO tasks (id,title,scheduled_date,scheduled_time,priority,created_at,updated_at) VALUES
('demo-plan','План на неделю',date('now','localtime'),'10:00','high',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('demo-walk','Прогулка в парке',date('now','localtime'),'18:30','medium',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('demo-book','Забрать книгу',date('now','localtime','+1 day'),'12:00','low',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);

INSERT INTO notes (id,title,content,is_favorite,created_at,updated_at) VALUES
('demo-note','Идеи на выходные','Велопрогулка и пикник у озера. Взять термос и фотоаппарат.',1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);

INSERT INTO accounts (id,name,type,initial_balance,created_at,updated_at) VALUES
('demo-card','Демо · Карта','card',2500,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);

INSERT INTO transactions (id,account_id,type,amount,occurred_at,description,created_at,updated_at) VALUES
('demo-pay','demo-card','income',12500,strftime('%Y-%m-%dT%H:%M:%fZ','now'),'Проект',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
('demo-lunch','demo-card','expense',320,strftime('%Y-%m-%dT%H:%M:%fZ','now'),'Обед',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
