-- Two Smith machine variations that were missing from the starter library.
INSERT INTO exercises (name, loader, loader_config, primary_muscles, secondary_muscles) VALUES
('Smith calf raise', 'smith', '{}', '{calf-gastroc}', '{calf-soleus}'),
('Smith split squat', 'smith', '{}', '{quad-rf,quad-vl,quad-vm,glute-max}', '{adductors,glute-med}');
